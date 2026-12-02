#!/usr/bin/env python3
"""
FDTD 3D de CUARTO COMPLETO a una frecuencia (por omisión 2.44 GHz, celda λ/10) para RadShield-MX.

Es la corrida de referencia de la cola de cálculo (docs/COLA-CALCULO.md, corrida C-01): da el patrón de
interferencia (fading de pequeña escala) y la mediana local dentro del cuarto plomado, para comprobar el modelo
multi-pared y Sionna RT. NO sustituye al FDTD de juntas (fdtd_juntas.py), que sigue siendo la base: con celdas de
λ/10 (12.3 mm) una rendija de 3 mm no se puede dibujar.

Entrada: la misma escena JSON que usa Sionna (herramientas/sionna_rt/ejemplo_cuarto_i131.json, o la que exporta el
Mapa RF 3D): paredes con capas, plafón, losas, emisores y juntas.

Dos modos de emisor:
  · interior (por omisión): un gateway o AP DENTRO del cuarto (la recomendación de #88/#89 para BLE). Las juntas se
    dejan cerradas: su fuga hacia afuera ya la da el FDTD de juntas. Aquí el resultado es directo y fiable.
  · pasillo: el emisor del servicio en la escena (AP del pasillo). Como la celda es mayor que el gap, las juntas se
    ENSANCHAN a una celda (12.3 mm): el resultado dentro del cuarto es una COTA SUPERIOR (pesimista para el blindaje,
    optimista para la cobertura). Se etiqueta así en el CSV.

Método: Yee 3D en float32, materiales por celda (escalera), concreto con ε' y σ de ITU-R P.2040-3 a la frecuencia,
plomo y acero como conductor perfecto (δ ≈ 4 µm ≪ celda), un maniquí de tejido opcional (músculo, ε' = 52.7,
σ = 1.74 S/m a 2.45 GHz; Gabriel 1996) sobre la cama. Borde absorbente: capa graduada con pérdida eléctrica y
magnética igualadas (σ*/μ0 = σ/ε0, perfil cúbico, 16 celdas). Fuente: dipolo vertical (corriente en una celda de
Ez) con pulso gaussiano modulado a f0; DFT en f0 sobre planos horizontales.

Normalización a dBm: el nivel recibido por una antena isotrópica es
    P_r(x) = PIRE · (λ/4π)² · (|E(x)| / |E_ref(1 m)|)²,   |E_ref(1 m)| = η0·k·|p̂| / (4π)
donde p̂ es la DFT del momento del dipolo (I·Δ). Se valida en espacio libre contra la fórmula de Friis
(pruebas/test_fdtd3d_cuarto.py, ±1 dB).

Salidas (en --salida, prefijo):
  <prefijo>.csv          x_m,y_m,z_m,nivel_dBm,servicio,fuente en la malla de la escena (0.25 m): media de potencia
                         en cada celda de la malla (promedio local, comparable con multi-pared y Sionna). El diálogo lo
                         importa igual que la malla de Sionna («Comparar con malla externa»).
  <prefijo>_fino.npz     |E|² fino (celda FDTD) por plano, para la estadística del fading.
  <prefijo>_resumen.json mediana, p10, p90, desviación del fading (dB) y tiempo de cómputo.

Uso (PowerShell 5.1 o bash; ver docs/COLA-CALCULO.md):
    python fdtd3d_cuarto.py ../sionna_rt/ejemplo_cuarto_i131.json --estimar
    python fdtd3d_cuarto.py ../sionna_rt/ejemplo_cuarto_i131.json --gpu --salida c01_interior
    python fdtd3d_cuarto.py ../sionna_rt/ejemplo_cuarto_i131.json --gpu --modo pasillo --servicio wifi24 --salida c01_pasillo

Licencia: código propio de RadShield-MX (no usa Meep ni openEMS, que son GPL).
"""
from __future__ import annotations

import argparse
import json
import math
import os
import sys
import time
from dataclasses import dataclass, field

import numpy as np

C0 = 299_792_458.0
EPS0 = 8.8541878128e-12
MU0 = 1.25663706212e-6
ETA0 = math.sqrt(MU0 / EPS0)

# ITU-R P.2040-3 Tabla 3: η' = a·f^b, σ = c·f^d (f en GHz). Mismos valores que src/lib/rf/materialesRF.ts.
P2040 = {
    'concreto': (5.24, 0.0, 0.0462, 0.7822),
    'ladrillo': (3.91, 0.0, 0.0238, 0.16),
    'yeso': (2.73, 0.0, 0.0085, 0.9395),
    'madera': (1.99, 0.0, 0.0047, 1.0718),
    'vidrio': (6.31, 0.0, 0.0036, 1.3394),
    'vidrio_plomado': (9.5, 0.0, 0.0036, 1.3394),
}
CONDUCTORES = {'plomo', 'acero'}
# Músculo a 2.45 GHz (Gabriel, Gabriel y Corthout 1996; base IT'IS): ε' ≈ 52.7, σ ≈ 1.74 S/m.
TEJIDO = (52.7, 1.74)

AIRE, PEC = 0, 1  # índices fijos de material


def _xp(gpu: bool):
    if gpu:
        try:
            import cupy  # type: ignore
            return cupy
        except Exception as e:  # pragma: no cover - depende de la PC
            print(f'[aviso] CuPy no disponible ({e}); se usa CPU (numpy).', file=sys.stderr)
    return np


def material_dielectrico(nombre: str, f_ghz: float) -> tuple[float, float]:
    a, b, c, d = P2040.get(nombre, P2040['concreto'])
    return a * f_ghz ** b, c * f_ghz ** d


@dataclass
class Dominio:
    x0: float
    y0: float
    z0: float
    dx: float
    nx: int
    ny: int
    nz: int
    nabs: int
    mat: np.ndarray  # uint8 (nx, ny, nz)
    tabla: list[tuple[float, float]] = field(default_factory=list)  # (ε', σ) por índice ≥ 2
    notas: list[str] = field(default_factory=list)

    def centro(self, i, j, k):
        return self.x0 + (np.asarray(i) + 0.5) * self.dx, self.y0 + (np.asarray(j) + 0.5) * self.dx, self.z0 + (np.asarray(k) + 0.5) * self.dx

    def indice(self, x, y, z):
        return int((x - self.x0) / self.dx), int((y - self.y0) / self.dx), int((z - self.z0) / self.dx)


def _emisor(escena: dict, servicio: str) -> dict | None:
    return next((e for e in escena.get('emisores', []) if e.get('servicio') == servicio and e.get('tipo') == 'interior'), None)


def caja_del_cuarto(escena: dict) -> tuple[float, float, float, float]:
    """Caja (x0, y0, x1, y1) del cuarto principal: la de las paredes cuyo id no es de baño; si no, la huella."""
    ps = [p for p in escena.get('paredes', []) if 'bano' not in p.get('id', '') and 'baño' not in p.get('nombre', '').lower()]
    if not ps:
        h = escena['huella']
        return h['x0'], h['y0'], h['x1'], h['y1']
    xs = [v for p in ps for v in (p['x1'], p['x2'])]
    ys = [v for p in ps for v in (p['y1'], p['y2'])]
    return min(xs), min(ys), max(xs), max(ys)


def construir_dominio(escena: dict, f_hz: float, dx: float | None = None, modo: str = 'interior', emisor_xyz=None,
                      margen_m: float = 0.3, nabs: int = 16, paciente: tuple[float, float] | None = None,
                      caja: tuple[float, float, float, float] | None = None, solo_forma: bool = False) -> Dominio:
    lam = C0 / f_hz
    dx = dx or lam / 10
    f_ghz = f_hz / 1e9
    techo = float(escena.get('techo_m', 3.0))
    losa_t = sum(c['espesor_mm'] for c in escena.get('losaTecho', {}).get('capas', [])) / 1000 or 0.15
    losa_p = sum(c['espesor_mm'] for c in escena.get('losaPiso', {}).get('capas', [])) / 1000 or 0.15
    bx0, by0, bx1, by1 = caja or caja_del_cuarto(escena)
    if emisor_xyz is not None:
        ex, ey, _ = emisor_xyz
        bx0, by0, bx1, by1 = min(bx0, ex), min(by0, ey), max(bx1, ex), max(by1, ey)
    x0, y0, z0 = bx0 - margen_m, by0 - margen_m, -losa_p - 0.1
    x1, y1, z1 = bx1 + margen_m, by1 + margen_m, techo + losa_t + 0.1
    # Capa absorbente por fuera del dominio útil.
    x0 -= nabs * dx; y0 -= nabs * dx; z0 -= nabs * dx
    nx, ny, nz = (int(math.ceil((b - a) / dx)) + nabs for a, b in ((x0, x1), (y0, y1), (z0, z1)))
    if solo_forma:
        return Dominio(x0, y0, z0, dx, nx, ny, nz, nabs, np.zeros((0, 0, 0), dtype=np.uint8))
    mat = np.zeros((nx, ny, nz), dtype=np.uint8)
    tabla: list[tuple[float, float]] = []
    indices: dict[str, int] = {}

    def idx(nombre: str) -> int:
        if nombre in CONDUCTORES:
            return PEC
        if nombre not in indices:
            indices[nombre] = 2 + len(tabla)
            tabla.append(TEJIDO if nombre == 'tejido' else material_dielectrico(nombre, f_ghz))
        return indices[nombre]

    xc = x0 + (np.arange(nx) + 0.5) * dx
    yc = y0 + (np.arange(ny) + 0.5) * dx
    zc = z0 + (np.arange(nz) + 0.5) * dx
    X, Y = np.meshgrid(xc, yc, indexing='ij')
    h = escena['huella']
    cx, cy = (h['x0'] + h['x1']) / 2, (h['y0'] + h['y1']) / 2
    # Losas sobre la huella (y un poco más, hasta el borde del dominio útil).
    en_huella = (X >= h['x0'] - 0.2) & (X <= h['x1'] + 0.2) & (Y >= h['y0'] - 0.2) & (Y <= h['y1'] + 0.2)
    for capas, za, zb in ((escena.get('losaPiso', {}).get('capas', []), -losa_p, 0.0),
                          (escena.get('losaTecho', {}).get('capas', []), techo, techo + losa_t)):
        nombre = max(capas, key=lambda c: c['espesor_mm'])['material'] if capas else 'concreto'
        ks = np.where((zc >= za) & (zc < zb))[0]
        if len(ks):
            sel = np.broadcast_to(en_huella[:, :, None], (nx, ny, len(ks)))
            bloque = mat[:, :, ks[0]:ks[-1] + 1]
            bloque[sel] = idx(nombre)
    k_muro = np.where((zc >= 0) & (zc < techo))[0]
    ka, kb = int(k_muro[0]), int(k_muro[-1]) + 1
    juntas = escena.get('juntas', [])
    notas: list[str] = []
    for p in escena.get('paredes', []):
        ax, ay, bx, by = p['x1'], p['y1'], p['x2'], p['y2']
        L = math.hypot(bx - ax, by - ay)
        if L < 1e-6:
            continue
        ux, uy = (bx - ax) / L, (by - ay) / L
        nxv, nyv = -uy, ux  # normal
        if (cx - ax) * nxv + (cy - ay) * nyv > 0:  # que la normal apunte hacia afuera (lejos del centro)
            nxv, nyv = -nxv, -nyv
        capas = [c for c in p.get('capas', []) if c['espesor_mm'] > 0] or [{'material': 'concreto', 'espesor_mm': 150}]
        T = sum(c['espesor_mm'] for c in capas) / 1000
        t = (X - ax) * ux + (Y - ay) * uy           # coordenada a lo largo del muro
        s = (X - ax) * nxv + (Y - ay) * nyv          # offset: < 0 hacia el interior, > 0 hacia afuera
        dentro = (t >= -T / 2) & (t <= L + T / 2)
        acum = -T / 2  # la primera capa es la cara interior
        pared2d = np.zeros((nx, ny), dtype=np.uint8)
        for c in capas:
            e = c['espesor_mm'] / 1000
            if c['material'] in CONDUCTORES:
                # Lámina conductora más delgada que la celda: al menos una celda continua (la más cercana a su plano).
                medio = acum + e / 2
                sel = dentro & (np.abs(s - medio) <= max(e, dx) / 2)
            else:
                sel = dentro & (s >= acum) & (s < acum + e)
            pared2d[sel & (pared2d == 0)] = idx(c['material'])
            acum += e
        muro = np.broadcast_to(pared2d[:, :, None] > 0, (nx, ny, kb - ka))
        bloque = mat[:, :, ka:kb]
        bloque[muro] = np.broadcast_to(pared2d[:, :, None], (nx, ny, kb - ka))[muro]
        # Juntas de esta pared
        for j in (jj for jj in juntas if jj.get('paredId') == p.get('id')):
            if j.get('tipo') == 'pasacables':
                lado = max(j.get('diametro_mm', 0) * 1e-3 * math.sqrt(math.pi) / 2, 0)
                if lado < 2 * dx and modo != 'pasillo':
                    continue
                lado = max(lado, dx)
                ta, tb, za, zb = j['a_m'] - lado / 2, j['b_m'] + lado / 2, j['z0_m'] - lado / 2, j['z1_m'] + lado / 2
            else:
                if modo != 'pasillo':
                    continue
                g = max(j.get('gap_mm', 0) * 1e-3, dx)
                ta, tb = min(j['a_m'], j['b_m']), max(j['a_m'], j['b_m'])
                za, zb = min(j['z0_m'], j['z1_m']), max(j['z0_m'], j['z1_m'])
                if tb - ta < 1e-6:
                    ta, tb = ta - g / 2, tb + g / 2
                if zb - za < 1e-6:
                    za, zb = za - g / 2, zb + g / 2
            hueco2d = (t >= ta) & (t <= tb) & (np.abs(s) <= T / 2 + dx)
            ks = np.where((zc >= max(za, 0)) & (zc <= min(zb, techo)))[0]
            if len(ks):
                b = mat[:, :, ks[0]:ks[-1] + 1]
                b[np.broadcast_to(hueco2d[:, :, None], b.shape)] = AIRE
            notas.append(f"junta {j.get('id')}: abierta {(tb - ta) * 1000:.0f} × {(zb - za) * 1000:.0f} mm"
                         + (' (ensanchada a 1 celda: cota superior)' if j.get('tipo') != 'pasacables' and j.get('gap_mm', 0) * 1e-3 < dx else ''))
    if paciente is not None:
        px, py = paciente
        selx = (xc >= px - 0.85) & (xc <= px + 0.85)
        sely = (yc >= py - 0.18) & (yc <= py + 0.18)
        selz = (zc >= 0.58) & (zc <= 0.82)
        mat[np.ix_(selx, sely, selz)] = idx('tejido')
        notas.append(f'maniquí de tejido 1.7 × 0.36 × 0.24 m en ({px:.2f}, {py:.2f})')
    return Dominio(x0, y0, z0, dx, nx, ny, nz, nabs, mat, tabla, notas)


def _coeficientes(dom: Dominio, dt: float, xp):
    """ca, cb (E) y da, db (H) por celda, float32. Capa absorbente graduada (σ*/μ0 = σ/ε0) en los 6 lados."""
    nx, ny, nz, n = dom.nx, dom.ny, dom.nz, dom.nabs
    eps = np.ones(2 + len(dom.tabla), dtype=np.float64)
    sig = np.zeros_like(eps)
    for i, (er, s) in enumerate(dom.tabla):
        eps[2 + i], sig[2 + i] = er, s
    # Perfil de la capa absorbente: σ(ρ) = σmax (ρ/n)^3, σmax para R0 = 1e-4 a incidencia normal.
    smax = -(3 + 1) * math.log(1e-4) / (2 * ETA0 * n * dom.dx)

    def perfil(N):
        k = np.arange(N)
        r = np.maximum(np.maximum(n - k - 0.5, k + 0.5 - (N - n)), 0) / n
        return smax * np.clip(r, 0, 1) ** 3
    sabs = (perfil(nx)[:, None, None] + perfil(ny)[None, :, None] + perfil(nz)[None, None, :]).astype(np.float32)
    ca = np.empty((nx, ny, nz), dtype=np.float32)
    cb = np.empty((nx, ny, nz), dtype=np.float32)
    for k in range(nz):  # por planos para no duplicar la memoria
        m = dom.mat[:, :, k]
        s_tot = sig[m] + sabs[:, :, k]
        e_tot = EPS0 * eps[m]
        a = s_tot * dt / (2 * e_tot)
        ca[:, :, k] = (1 - a) / (1 + a)
        cb[:, :, k] = (dt / (e_tot * dom.dx)) / (1 + a)
        pec = m == PEC
        ca[:, :, k][pec] = 0.0
        cb[:, :, k][pec] = 0.0
    am = sabs * dt / (2 * EPS0)  # σ*/(2μ0)·dt con σ* = σ μ0/ε0
    da = ((1 - am) / (1 + am)).astype(np.float32)
    db = ((dt / (MU0 * dom.dx)) / (1 + am)).astype(np.float32)
    return xp.asarray(ca), xp.asarray(cb), xp.asarray(da), xp.asarray(db)


def correr(dom: Dominio, f_hz: float, fuente_ijk: tuple[int, int, int], planos_k: list[int], gpu: bool = False,
           pasos_max: int | None = None, tol: float = 1e-5, progreso: bool | int = True, devolver_campos: bool = False) -> dict:
    xp = _xp(gpu)
    dt = 0.99 * dom.dx / (C0 * math.sqrt(3))
    ca, cb, da, db = _coeficientes(dom, dt, xp)
    nx, ny, nz = dom.nx, dom.ny, dom.nz
    Z = lambda: xp.zeros((nx, ny, nz), dtype=xp.float32)
    Ex, Ey, Ez, Hx, Hy, Hz = Z(), Z(), Z(), Z(), Z(), Z()
    w = 2 * math.pi * f_hz
    tau = 1 / (math.pi * 0.5e9)  # ancho de banda ≈ ±0.5 GHz
    t0 = 4 * tau
    corriente = lambda t: math.exp(-((t - t0) / tau) ** 2) * math.sin(w * (t - t0))  # A
    i, j, k = fuente_ijk
    D = {c: xp.zeros((len(planos_k), nx, ny), dtype=xp.complex64) for c in ('x', 'y', 'z')}
    kp = xp.asarray(planos_k)
    p_hat = 0j
    if pasos_max is None:
        pasos_max = pasos_limite(dom, dt)
    pico, n = 0.0, 0
    t_ini = time.perf_counter()

    def dfwd(A, eje):
        out = xp.zeros_like(A)
        if eje == 0: out[:-1] = A[1:] - A[:-1]
        elif eje == 1: out[:, :-1] = A[:, 1:] - A[:, :-1]
        else: out[:, :, :-1] = A[:, :, 1:] - A[:, :, :-1]
        return out

    def dbwd(A, eje):
        out = A.copy()
        if eje == 0: out[1:] -= A[:-1]
        elif eje == 1: out[:, 1:] -= A[:, :-1]
        else: out[:, :, 1:] -= A[:, :, :-1]
        return out

    for n in range(pasos_max):
        # H en n+1/2
        Hx *= da; Hx -= db * (dfwd(Ez, 1) - dfwd(Ey, 2))
        Hy *= da; Hy -= db * (dfwd(Ex, 2) - dfwd(Ez, 0))
        Hz *= da; Hz -= db * (dfwd(Ey, 0) - dfwd(Ex, 1))
        # E en n+1
        Ex *= ca; Ex += cb * (dbwd(Hz, 1) - dbwd(Hy, 2))
        Ey *= ca; Ey += cb * (dbwd(Hx, 2) - dbwd(Hz, 0))
        Ez *= ca; Ez += cb * (dbwd(Hy, 0) - dbwd(Hx, 1))
        t_j = (n + 0.5) * dt
        I = corriente(t_j)
        # Dipolo de Hertz: densidad de corriente I/Δ² en una celda de Ez → momento p = I·Δ.
        Ez[i, j, k] -= (dt / EPS0) * I / dom.dx ** 2
        p_hat += I * dom.dx * complex(math.cos(w * t_j), -math.sin(w * t_j))
        fase = complex(math.cos(w * (n + 1) * dt), -math.sin(w * (n + 1) * dt))
        D['x'] += fase * Ex[:, :, kp].transpose(2, 0, 1)
        D['y'] += fase * Ey[:, :, kp].transpose(2, 0, 1)
        D['z'] += fase * Ez[:, :, kp].transpose(2, 0, 1)
        if n % 200 == 0:
            en = float(xp.sum(Ex.astype(xp.float64) ** 2) + xp.sum(Ey.astype(xp.float64) ** 2) + xp.sum(Ez.astype(xp.float64) ** 2))
            pico = max(pico, en)
            if progreso and n % (1000 if progreso is True else int(progreso)) == 0:
                print(f'  paso {n}/{pasos_max}  energía {en / pico if pico else 0:.2e} del pico  {time.perf_counter() - t_ini:.0f} s', file=sys.stderr)
            if n * dt > 2 * t0 and pico > 0 and en < tol * pico:
                break
    E2 = sum(xp.abs(D[c]) ** 2 for c in ('x', 'y', 'z'))
    E2 = E2.get() if hasattr(E2, 'get') else np.asarray(E2)
    k0 = w / C0
    e_ref = ETA0 * k0 * abs(p_hat) / (4 * math.pi)  # |E| a 1 m en el plano ecuatorial del dipolo
    out = {'E2': E2.astype(np.float64), 'E_ref2': e_ref ** 2, 'pasos': n + 1, 'segundos': time.perf_counter() - t_ini, 'dt': dt}
    if devolver_campos:
        out['campos'] = {k: (v.get() if hasattr(v, 'get') else v) for k, v in (('Ex', Ex), ('Ey', Ey), ('Ez', Ez))}
    return out


def pasos_limite(dom: Dominio, dt: float, rebotes: int = 25) -> int:
    """Tope de pasos: el pulso más `rebotes` recorridos de la diagonal del dominio. La corrida suele parar antes por el
    criterio de energía (1e-5 del pico): el concreto de 150 mm delante del plomo quita ≈ 15–20 dB por rebote a 2.4 GHz."""
    diam = math.sqrt(sum(((dom.nx, dom.ny, dom.nz)[q] * dom.dx) ** 2 for q in range(3)))
    return int((8 / (math.pi * 0.5e9) + rebotes * diam / C0) / dt)


def nivel_dbm(E2: np.ndarray, E_ref2: float, pire_dbm: float, f_hz: float) -> np.ndarray:
    lam = C0 / f_hz
    return pire_dbm + 20 * math.log10(lam / (4 * math.pi)) + 10 * np.log10(np.maximum(E2, 1e-300) / E_ref2)


def estimar(dom: Dominio, f_hz: float, mceldas_s_cpu: float = 35.0, mceldas_s_gpu: float = 2000.0) -> dict:
    """Celdas, memoria y tiempo. Rendimiento medido: numpy ≈ 35 M celdas·paso/s (2 núcleos, float32; numpy usa
    un núcleo por operación, así que la PC de 23 núcleos rinde parecido). GPU: ≈ 2000 M celdas·paso/s es un supuesto
    conservador para una NVIDIA de escritorio con CuPy (el kernel está limitado por ancho de banda de memoria)."""
    n = dom.nx * dom.ny * dom.nz
    dt = 0.99 * dom.dx / (C0 * math.sqrt(3))
    tope = pasos_limite(dom, dt)
    tipico = pasos_limite(dom, dt, rebotes=8)
    return {'celdas': n, 'forma': (dom.nx, dom.ny, dom.nz), 'dx_mm': dom.dx * 1e3, 'pasos_max': tope, 'pasos_tipicos': tipico,
            'memoria_GB': n * 58 / 1e9, 'min_cpu': n * tipico / (mceldas_s_cpu * 1e6) / 60,
            'min_gpu': n * tipico / (mceldas_s_gpu * 1e6) / 60}


def main(argv=None):
    # En Windows, con la salida redirigida, Python usa cp1252 y no puede imprimir «σ» ni «λ».
    for flujo in (sys.stdout, sys.stderr):
        if hasattr(flujo, 'reconfigure'):
            flujo.reconfigure(encoding='utf-8', errors='replace')
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('escena', help='JSON de escena RadShield (el mismo de Sionna)')
    ap.add_argument('--f-ghz', type=float, default=2.44)
    ap.add_argument('--celdas-por-lambda', type=float, default=10.0)
    ap.add_argument('--modo', choices=['interior', 'pasillo'], default='interior')
    ap.add_argument('--servicio', default='ble', help='servicio del CSV (y emisor de la escena en modo pasillo)')
    ap.add_argument('--emisor', help='x,y,z en m (plano); por omisión el centro del plafón del cuarto (interior) o el de la escena (pasillo)')
    ap.add_argument('--pire', type=float, help='PIRE en dBm; por omisión la del emisor de la escena (o 0 dBm)')
    ap.add_argument('--paciente', help='x,y (m) del centro de un maniquí de tejido sobre la cama, p. ej. 3.1,4.24. Apagado por '
                    'omisión: a λ/10 el tejido (λ_tejido ≈ 17 mm a 2.4 GHz) queda sub-resuelto y su reflexión es aproximada')
    ap.add_argument('--alturas', help='alturas de los planos (m), p. ej. 0.75,1.25,1.75; por omisión las de la malla')
    ap.add_argument('--gpu', action='store_true')
    ap.add_argument('--pasos-max', type=int)
    ap.add_argument('--tol', type=float, default=1e-5, help='criterio de paro: energía restante / pico (1e-5 → error de la DFT < 0.1 dB)')
    ap.add_argument('--estimar', action='store_true', help='sólo celdas, memoria y tiempo')
    ap.add_argument('--salida', default='fdtd_cuarto')
    ap.add_argument('--caja', help='x0,y0,x1,y1 (m, plano): calcula sólo ese recorte con la celda completa (p. ej. puerta + '
                                   'pasillo a 5.5 GHz, que no cabe entero en 24 GB). Lo que queda fuera no refleja: '
                                   'aproximación, se anota en el resumen')
    a = ap.parse_args(argv)
    escena = json.load(open(a.escena, encoding='utf-8'))
    f = a.f_ghz * 1e9
    dx = C0 / f / a.celdas_por_lambda
    em = _emisor(escena, a.servicio)
    bx0, by0, bx1, by1 = caja_del_cuarto(escena)
    if a.emisor:
        exyz = tuple(float(v) for v in a.emisor.split(','))
    elif a.modo == 'pasillo':
        if not em:
            sys.exit(f'la escena no tiene emisor interior para {a.servicio}')
        exyz = (em['x_m'], em['y_m'], em['z_m'])
    else:
        exyz = ((bx0 + bx1) / 2, (by0 + by1) / 2, float(escena.get('techo_m', 3.0)) - 0.3)
    pire = a.pire if a.pire is not None else (em['pire_dBm'] if em else 0.0)
    pac = tuple(float(v) for v in a.paciente.split(',')) if a.paciente else None
    caja = tuple(float(v) for v in a.caja.split(',')) if a.caja else None
    if caja is not None and (len(caja) != 4 or caja[0] >= caja[2] or caja[1] >= caja[3]):
        sys.exit('--caja espera x0,y0,x1,y1 con x0 < x1 e y0 < y1')
    est = estimar(construir_dominio(escena, f, dx, a.modo, exyz, caja=caja, solo_forma=True), f)
    print(f"dominio {est['forma']} = {est['celdas'] / 1e6:.1f} M celdas de {est['dx_mm']:.1f} mm, ~{est['memoria_GB']:.1f} GB; "
          f"~{est['pasos_tipicos']} pasos típicos (tope {est['pasos_max']}); ~{est['min_cpu']:.0f} min CPU (numpy), ~{est['min_gpu']:.1f} min GPU")
    if a.estimar:
        return est
    dom = construir_dominio(escena, f, dx, a.modo, exyz, paciente=pac, caja=caja)
    if caja is not None:
        dom.notas.append(f'recorte {caja} m: fuera del recorte no hay paredes ni reflexiones (aproximación)')
    for nota in dom.notas:
        print('  ' + nota)
    malla = escena['malla']
    alturas = [float(v) for v in a.alturas.split(',')] if a.alturas else [z for z in malla['alturas_m'] if 0 < z < float(escena.get('techo_m', 3))]
    planos = [dom.indice(0, 0, z)[2] for z in alturas]
    fi = dom.indice(*exyz)
    r = correr(dom, f, fi, planos, gpu=a.gpu, pasos_max=a.pasos_max, tol=a.tol)
    print(f"{r['pasos']} pasos en {r['segundos']:.0f} s")
    niv = nivel_dbm(r['E2'], r['E_ref2'], pire, f)
    etiqueta = f"fdtd-{a.modo}" + ('-cota-superior' if a.modo == 'pasillo' else '')
    # Malla de la escena: promedio de potencia en cada celda de 0.25 m (dentro del dominio útil).
    cm = malla['celda_m']
    xs = np.arange(malla['x0_m'] + cm / 2, malla['x1_m'], cm)
    ys = np.arange(malla['y0_m'] + cm / 2, malla['y1_m'], cm)
    ic = lambda v, o: (v - o) / dom.dx
    filas, resumen = [], {'modo': a.modo, 'servicio': a.servicio, 'f_GHz': a.f_ghz, 'pire_dBm': pire, 'emisor_m': exyz,
                          'celdas': est['celdas'], 'dx_mm': est['dx_mm'], 'pasos': r['pasos'], 'segundos': r['segundos'],
                          'gpu': bool(a.gpu), 'notas': dom.notas, 'planos': []}
    lim = dom.nabs + 2
    xc, yc, _ = dom.centro(np.arange(dom.nx), np.arange(dom.ny), 0)
    dentro_cuarto = ((xc[:, None] > bx0 + 0.1) & (xc[:, None] < bx1 - 0.1) & (yc[None, :] > by0 + 0.1) & (yc[None, :] < by1 - 0.1))
    for q, z in enumerate(alturas):
        E2 = r['E2'][q]
        for x in xs:
            for y in ys:
                i0, i1 = int(ic(x - cm / 2, dom.x0)), int(ic(x + cm / 2, dom.x0))
                j0, j1 = int(ic(y - cm / 2, dom.y0)), int(ic(y + cm / 2, dom.y0))
                if i0 < lim or j0 < lim or i1 > dom.nx - lim or j1 > dom.ny - lim:
                    continue
                bloque = E2[i0:i1, j0:j1]
                filas.append((x, y, z, float(nivel_dbm(np.array([bloque.mean()]), r['E_ref2'], pire, f)[0])))
        # Estadística del fading dentro del cuarto: nivel fino menos su media local (ventana de 0.25 m ≈ 2λ).
        fino = niv[q][dentro_cuarto]
        w = max(1, int(round(cm / dom.dx)))
        from numpy.lib.stride_tricks import sliding_window_view
        if E2.shape[0] > w and E2.shape[1] > w:
            med = sliding_window_view(E2, (w, w)).mean(axis=(-1, -2))
            loc = 10 * np.log10(np.maximum(E2[w // 2: w // 2 + med.shape[0], w // 2: w // 2 + med.shape[1]], 1e-300) / np.maximum(med, 1e-300))
            sel = dentro_cuarto[w // 2: w // 2 + med.shape[0], w // 2: w // 2 + med.shape[1]]
            fad = loc[sel]
        else:
            fad = np.array([0.0])
        resumen['planos'].append({'z_m': z, 'mediana_dBm': float(np.median(fino)), 'p10_dBm': float(np.percentile(fino, 10)),
                                  'p90_dBm': float(np.percentile(fino, 90)), 'fading_std_dB': float(np.std(fad)),
                                  'fading_p1_dB': float(np.percentile(fad, 1))})
    base = os.path.splitext(a.salida)[0]
    with open(f'{base}.csv', 'w', encoding='utf-8') as fh:
        fh.write(f'# FDTD 3D cuarto completo {a.f_ghz:g} GHz λ/{a.celdas_por_lambda:g} ({etiqueta}); RadShield-MX fdtd3d_cuarto.py\n')
        fh.write('x_m,y_m,z_m,nivel_dBm,servicio,fuente\n')
        for x, y, z, v in filas:
            fh.write(f'{x:.3f},{y:.3f},{z:.3f},{v:.2f},{a.servicio},{etiqueta}\n')
    np.savez_compressed(f'{base}_fino.npz', nivel_dBm=niv.astype(np.float32), alturas_m=np.array(alturas), x0=dom.x0, y0=dom.y0, dx=dom.dx)
    with open(f'{base}_resumen.json', 'w', encoding='utf-8') as fh:
        json.dump(resumen, fh, ensure_ascii=False, indent=1)
    for pl in resumen['planos']:
        print(f"  z = {pl['z_m']:.2f} m: mediana {pl['mediana_dBm']:.1f} dBm (p10 {pl['p10_dBm']:.1f}, p90 {pl['p90_dBm']:.1f}); "
              f"fading σ = {pl['fading_std_dB']:.1f} dB, p1 = {pl['fading_p1_dB']:.1f} dB")
    print(f'escrito {base}.csv, {base}_fino.npz, {base}_resumen.json')
    return resumen


if __name__ == '__main__':
    main()
