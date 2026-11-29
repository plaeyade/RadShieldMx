#!/usr/bin/env python3
"""
FDTD 2D de onda completa para la FUGA de RF por juntas y puertas de un cuarto plomado (RadShield-MX).

Bandera del front: VITE_RF_JUNTAS_FDTD (apagada por omisión). Documentación: docs/RF-ONDA-COMPLETA-JUNTAS.md.

Qué calcula
-----------
Para una junta larga (rendija de puerta, traslape de marco) en un conductor (plomo o acero, que a estas frecuencias
es un conductor perfecto: δ ≈ 4 µm a 2.44 GHz, mucho menor que la lámina) se resuelve la sección transversal 2D
con las ecuaciones de Maxwell completas (Yee, 1966) y se obtiene el **ancho de transmisión por metro de junta**

    σ_w(f) = P_transmitida(f) por metro de junta / S_incidente(f)        [m]

Es decir: la potencia que pasa por un metro de junta equivale a la que cae sobre una franja de σ_w de ancho. Para un
muro de área A con juntas de longitud total ℓ, la transmisión del muro por fuga es T ≈ Σ σ_w·ℓ / A, y su pérdida
equivalente es L = −10·log10(T). En el mapa RF la junta se trata como una fuente secundaria local (ver fugaJuntas.ts).

Se calculan las dos polarizaciones:
  · TEz (E perpendicular a los bordes de la rendija): la rendija es una guía de placas paralelas con modo TEM, SIN
    frecuencia de corte → es la que fuga. Resonancias de Fabry-Perot cuando la profundidad ≈ n·λ/2; en resonancia
    σ_w ≈ λ/π (Takakura, PRL 86:5601, 2001), el máximo físico para un canal monomodo en 2D.
  · TMz (E paralelo a la rendija): guía bajo corte para gap < λ/2, decae como exp(−α·D), α = √((π/w)² − k²).
El valor para polarización aleatoria es el promedio de ambas.

Método
------
  · Yee 2D, malla uniforme, PEC en escalera, CPML (Roden y Gedney 2000) con CFS (α) en x e y, periodicidad en y
    (la onda plana incidente es uniforme en y y la CPML en y no la toca; lo que difracta la junta se absorbe).
  · Fuente: lámina de corriente con pulso derivada de gaussiana (0.4–7 GHz en una sola corrida).
  · Flujo de Poynting por DFT sobre una línea detrás de la junta, dividido entre el de una corrida de referencia
    sin pantalla (1D exacto, mismo Δt), así se cancelan los desfases de la malla.
  · Celda: Δ = min(gap/2, λ_min/20, 1 mm). Δt = 0.99 de Courant. Con gap/4 el resultado cambia < 0.3 dB
    (rendija de 2 mm × 10 mm, 0.6–6.5 GHz) y con el doble de ancho lateral < 0.1 dB: ver docs §4.

Uso
---
    python fdtd_juntas.py --caso rendija --gap 3 --prof 50            # un caso, imprime σ_w a 2.44 y 5 GHz
    python fdtd_juntas.py --tabla ../../src/data/rf/fugaJuntasFDTD.json  # tabla completa para el front
    python fdtd_juntas.py --tabla salida.json --gpu                    # lo mismo en GPU NVIDIA (CuPy)
    python fdtd_juntas.py --estimar                                    # celdas, memoria y tiempo por caso

Licencia: código propio de RadShield-MX (no usa Meep ni openEMS, que son GPL).
"""
from __future__ import annotations

import argparse
import json
import math
import os
import sys
import time
from dataclasses import asdict, dataclass, field

import numpy as np

C0 = 299_792_458.0
EPS0 = 8.8541878128e-12
MU0 = 1.25663706212e-6
ETA0 = math.sqrt(MU0 / EPS0)

F_MIN_HZ = 0.4e9
F_MAX_HZ = 7.0e9
# Rejilla de frecuencias de la tabla: 0.5–7 GHz cada 0.1 GHz más las frecuencias de las capas del Mapa RF 3D.
FRECUENCIAS_TABLA_GHZ = sorted(set([round(0.5 + 0.1 * k, 3) for k in range(66)] + [
    0.539, 0.611, 0.780, 0.881, 1.413, 1.960, 2.140, 2.437, 2.440, 2.655, 3.450, 5.0, 5.5, 5.8, 6.5]))


def _xp(gpu: bool):
    if gpu:
        try:
            import cupy  # type: ignore
            return cupy
        except Exception as e:  # pragma: no cover - depende de la PC
            print(f'[aviso] CuPy no disponible ({e}); se usa CPU (numpy).', file=sys.stderr)
    return np


@dataclass
class Geometria:
    """Sección transversal de la junta. x = dirección de propagación (a través del muro), y = a lo ancho del gap."""
    tipo: str                 # 'rendija' | 'traslape' | 'sin_pantalla'
    gap_mm: float = 3.0
    prof_mm: float = 2.0      # rendija: profundidad del canal (espesor del conductor en el borde de la puerta)
    lamina_mm: float = 2.0    # traslape: espesor de cada lámina (muro y hoja de puerta)
    traslape_mm: float = 25.0  # traslape: longitud del recorrido paralelo entre láminas

    def clave(self) -> str:
        if self.tipo == 'rendija':
            return f'rendija_g{self.gap_mm:g}_p{self.prof_mm:g}'
        if self.tipo == 'traslape':
            return f'traslape_g{self.gap_mm:g}_t{self.traslape_mm:g}'
        return 'sin_pantalla'


@dataclass
class Malla:
    dx: float
    nx: int
    ny: int
    npml: int
    i_fuente: int
    i_medida: int
    metal: np.ndarray = field(repr=False)


def celda_para(g: Geometria, f_max_hz: float = F_MAX_HZ, celdas_por_gap: int = 2) -> float:
    lam_min = C0 / f_max_hz
    return min(g.gap_mm * 1e-3 / celdas_por_gap, lam_min / 20, 1e-3)


def construir_malla(g: Geometria, dx: float | None = None, npml: int = 16, semiancho_mm: float | None = None) -> Malla:
    """Pantalla conductora (máscara de celdas) centrada en y; la onda llega desde −x."""
    dx = dx or celda_para(g)
    c = lambda mm: max(1, int(round(mm * 1e-3 / dx)))
    gap = c(g.gap_mm)
    if g.tipo == 'rendija':
        espesor_x = c(g.prof_mm)
    elif g.tipo == 'traslape':
        espesor_x = 2 * c(g.lamina_mm) + gap
    else:
        espesor_x = 0
    frente = c(12.0)
    atras = c(12.0)
    semi = semiancho_mm if semiancho_mm is not None else max(45.0, 4 * g.gap_mm + (g.traslape_mm if g.tipo == 'traslape' else 0) + 25)
    ny = 2 * c(semi) + 2 * npml
    nx = 2 * npml + frente + espesor_x + atras
    metal = np.zeros((nx, ny), dtype=bool)
    x0 = npml + frente
    jc = ny // 2
    if g.tipo == 'rendija':
        # Conductor de espesor «prof» con una rendija de ancho «gap» centrada en y.
        j0 = jc - gap // 2
        metal[x0:x0 + espesor_x, :] = True
        metal[x0:x0 + espesor_x, j0:j0 + gap] = False
    elif g.tipo == 'traslape':
        # Lámina del muro (frente) con abertura en y ≥ jc; lámina de la puerta (atrás, separada «gap») que tapa
        # y ≥ jc − traslape. El único camino: abertura → canal de ancho «gap» y largo «traslape» → salida en y < jc − t.
        lam = c(g.lamina_mm)
        t = c(g.traslape_mm)
        metal[x0:x0 + lam, :jc] = True
        metal[x0 + lam + gap:x0 + 2 * lam + gap, jc - t:] = True
    i_fuente = npml + 3
    i_medida = x0 + espesor_x + 3
    return Malla(dx=dx, nx=nx, ny=ny, npml=npml, i_fuente=i_fuente, i_medida=i_medida, metal=metal)


def _perfil(n_nodos: int, n_celdas: int, npml: int, medio: bool, dx: float, dt: float, m: float = 3.0):
    """Coeficientes CPML b, c (kappa = 1) en nodos enteros (medio=False) o semienteros."""
    p = np.arange(n_nodos, dtype=float) + (0.5 if medio else 0.0)
    rho = np.maximum.reduce([npml - p, p - (n_celdas - npml), np.zeros_like(p)]) / npml
    rho = np.clip(rho, 0, 1)
    smax = 0.8 * (m + 1) / (ETA0 * dx)
    amax = 2 * math.pi * 0.3e9 * EPS0
    sigma = smax * rho ** m
    alpha = amax * (1 - rho)
    b = np.exp(-(sigma + alpha) * dt / EPS0)
    with np.errstate(invalid='ignore', divide='ignore'):
        cc = np.where(sigma > 0, sigma / (sigma + alpha) * (b - 1), 0.0)
    return b, cc


def _pulso(tau: float, t0: float):
    return lambda t: -((t - t0) / tau) * math.exp(-((t - t0) / tau) ** 2)


@dataclass
class ResultadoFDTD:
    clave: str
    pol: str
    f_hz: np.ndarray
    flujo: np.ndarray           # potencia por metro de junta (unidades de malla)
    pasos: int
    segundos: float
    celdas: int
    dx: float


def correr(malla: Malla, pol: str, f_hz: np.ndarray, gpu: bool = False, pasos_max: int = 60000,
           tol: float = 1e-6, ny_override: int | None = None, metal: np.ndarray | None = None, dt: float | None = None,
           clave: str = '') -> ResultadoFDTD:
    """Corre una polarización ('te' = TEz, Ey/Hz, la que fuga; 'tm' = TMz, Ez) y devuelve el flujo DFT."""
    xp = _xp(gpu)
    dx = dy = malla.dx
    nx = malla.nx
    ny = ny_override or malla.ny
    metal = malla.metal if metal is None else metal
    dt = dt or 0.99 / (C0 * math.sqrt(1 / dx ** 2 + 1 / dy ** 2))
    tau = 1 / (math.pi * math.sqrt(2) * 2.2e9)
    src = _pulso(tau, 5 * tau)
    npml = malla.npml
    # Perfiles x (no periódico) e y (periódico con CPML en los extremos: absorbe lo que la junta difracta)
    bxe, cxe = _perfil(nx + 1, nx, npml, False, dx, dt)
    bxh, cxh = _perfil(nx, nx, npml, True, dx, dt)
    if ny > 2 * npml:
        bye, cye = _perfil(ny, ny, npml, False, dy, dt)
        byh, cyh = _perfil(ny, ny, npml, True, dy, dt)
    else:
        bye = byh = np.ones(ny)
        cye = cyh = np.zeros(ny)
    A = lambda a: xp.asarray(a)
    bxe, cxe, bxh, cxh = A(bxe)[:, None], A(cxe)[:, None], A(bxh)[:, None], A(cxh)[:, None]
    bye, cye, byh, cyh = A(bye)[None, :], A(cye)[None, :], A(byh)[None, :], A(cyh)[None, :]
    met = A(metal) if metal.shape[1] == ny else A(np.zeros((nx, ny), dtype=bool))
    ce, ch = dt / EPS0, dt / MU0
    w = 2 * math.pi * f_hz
    wx = A(w)
    nf = len(f_hz)
    Ef = xp.zeros((nf, ny), dtype=complex)
    Hf = xp.zeros((nf, ny), dtype=complex)
    im = malla.i_medida
    t_ini = time.perf_counter()
    if pol == 'te':
        Hz = xp.zeros((nx, ny))
        Ex = xp.zeros((nx, ny))
        Ey = xp.zeros((nx + 1, ny))
        p_exy = xp.zeros((nx, ny)); p_eyx = xp.zeros((nx + 1, ny))
        p_hzx = xp.zeros((nx, ny)); p_hzy = xp.zeros((nx, ny))
        m_ex = met | xp.roll(met, 1, axis=1)
        m_ey = xp.zeros((nx + 1, ny), dtype=bool)
        m_ey[1:-1] = met[1:] | met[:-1]
        m_ey[0] = True; m_ey[-1] = True
    else:
        Ez = xp.zeros((nx + 1, ny))
        Hx = xp.zeros((nx + 1, ny))
        Hy = xp.zeros((nx, ny))
        p_ezx = xp.zeros((nx + 1, ny)); p_ezy = xp.zeros((nx + 1, ny))
        p_hxy = xp.zeros((nx + 1, ny)); p_hyx = xp.zeros((nx, ny))
        cel = xp.zeros((nx + 2, ny), dtype=bool)  # celdas con borde ficticio
        cel[1:-1] = met
        m_ez = cel[1:] | cel[:-1]
        m_ez = m_ez | xp.roll(m_ez, 1, axis=1)
        m_ez[0] = True; m_ez[-1] = True
    pico = 0.0
    n = 0
    # Criterio de parada: energía electromagnética TOTAL del dominio < tol·máximo, y nunca antes de que el pulso
    # haya podido recorrer 3 veces el dominio (si no, una junta larga se corta antes de que llegue la onda).
    t_min = 12 * tau + 3 * (nx + ny) * dx / C0
    for n in range(pasos_max):
        t = n * dt
        if pol == 'te':
            dHz_dy = (Hz - xp.roll(Hz, 1, axis=1)) / dy
            p_exy = bye * p_exy + cye * dHz_dy
            Ex += ce * (dHz_dy + p_exy)
            dHz_dx = (Hz[1:] - Hz[:-1]) / dx
            p_eyx[1:-1] = bxe[1:-1] * p_eyx[1:-1] + cxe[1:-1] * dHz_dx
            Ey[1:-1] -= ce * (dHz_dx + p_eyx[1:-1])
            Ey[malla.i_fuente] -= ce * src(t + 0.5 * dt) / dx
            Ex[m_ex] = 0.0
            Ey[m_ey] = 0.0
            dEy_dx = (Ey[1:] - Ey[:-1]) / dx
            dEx_dy = (xp.roll(Ex, -1, axis=1) - Ex) / dy
            p_hzx = bxh * p_hzx + cxh * dEy_dx
            p_hzy = byh * p_hzy + cyh * dEx_dy
            Hz -= ch * (dEy_dx + p_hzx - dEx_dy - p_hzy)
            e_l = Ey[im]
            h_l = 0.5 * (Hz[im - 1] + Hz[im])
            s = 1.0
        else:
            dEz_dy = (xp.roll(Ez, -1, axis=1) - Ez) / dy
            p_hxy = byh * p_hxy + cyh * dEz_dy
            Hx -= ch * (dEz_dy + p_hxy)
            dEz_dx = (Ez[1:] - Ez[:-1]) / dx
            p_hyx = bxh * p_hyx + cxh * dEz_dx
            Hy += ch * (dEz_dx + p_hyx)
            dHy_dx = (Hy[1:] - Hy[:-1]) / dx
            dHx_dy = (Hx - xp.roll(Hx, 1, axis=1)) / dy
            p_ezx[1:-1] = bxe[1:-1] * p_ezx[1:-1] + cxe[1:-1] * dHy_dx
            p_ezy = bye * p_ezy + cye * dHx_dy
            Ez[1:-1] += ce * (dHy_dx + p_ezx[1:-1] - dHx_dy[1:-1] - p_ezy[1:-1])
            Ez[malla.i_fuente] -= ce * src(t + dt) / dx
            Ez[m_ez] = 0.0
            e_l = Ez[im]
            h_l = 0.5 * (Hy[im - 1] + Hy[im])
            s = -1.0
        # DFT: E en t_{n+1}, H en t_{n+1/2} (TE) — el desfase se cancela con la referencia (misma malla y Δt).
        fase_e = xp.exp(-1j * wx * ((n + 1) * dt))[:, None]
        Ef += fase_e * e_l[None, :]
        Hf += fase_e * h_l[None, :]
        if n % 200 == 0:
            if pol == 'te':
                en = float(xp.sum(Ex * Ex) + xp.sum(Ey * Ey) + ETA0 ** 2 * xp.sum(Hz * Hz))
            else:
                en = float(xp.sum(Ez * Ez) + ETA0 ** 2 * (xp.sum(Hx * Hx) + xp.sum(Hy * Hy)))
            pico = max(pico, en)
            if t > t_min and pico > 0 and en < tol * pico:
                break
    flujo = s * xp.real(xp.sum(Ef * xp.conj(Hf), axis=1)) * dy
    flujo = flujo.get() if hasattr(flujo, 'get') else np.asarray(flujo)
    return ResultadoFDTD(clave=clave, pol=pol, f_hz=f_hz, flujo=flujo, pasos=n + 1, segundos=time.perf_counter() - t_ini,
                         celdas=nx * ny, dx=dx)


def sigma_w(g: Geometria, f_hz: np.ndarray, gpu: bool = False, dx: float | None = None, **kw) -> dict:
    """σ_w (m) por polarización para la geometría g. Devuelve también el costo (celdas, pasos, s)."""
    malla = construir_malla(g, dx=dx, **kw)
    dt = 0.99 / (C0 * math.sqrt(2) / malla.dx)
    out: dict = {'clave': g.clave(), 'geometria': asdict(g), 'dx_mm': malla.dx * 1e3, 'nx': malla.nx, 'ny': malla.ny}
    ancho = malla.ny * malla.dx
    for pol in ('te', 'tm'):
        ref = correr(malla, pol, f_hz, gpu=gpu, ny_override=1, metal=np.zeros((malla.nx, 1), dtype=bool), dt=dt)
        # la referencia es 1D (Ny = 1): flujo por metro de ancho = flujo / dy
        s_inc = ref.flujo / malla.dx
        r = correr(malla, pol, f_hz, gpu=gpu, dt=dt, clave=g.clave())
        sig = r.flujo / s_inc
        out[pol] = sig
        out[f'pasos_{pol}'] = r.pasos
        out[f'seg_{pol}'] = r.segundos
    out['celdas'] = malla.nx * malla.ny
    out['ancho_m'] = ancho
    out['prom'] = 0.5 * (out['te'] + out['tm'])
    return out


def suavizar(f: np.ndarray, v: np.ndarray, ventana: float = 0.05) -> np.ndarray:
    """Promedio en ±ventana·f (variación real del gap y ancho de canal): quita picos de resonancia irreales."""
    out = np.empty_like(v)
    for k, fk in enumerate(f):
        sel = (f >= fk * (1 - ventana)) & (f <= fk * (1 + ventana))
        out[k] = np.mean(v[sel])
    return out


# Casos de la tabla: gaps 1–10 mm (lo pedido), profundidades típicas de puerta plomada y traslapes de marco.
CASOS_TABLA = (
    [Geometria('rendija', gap_mm=g, prof_mm=p) for p in (2, 10, 50) for g in (1, 2, 3, 5, 10)]
    + [Geometria('traslape', gap_mm=g, traslape_mm=t) for t in (10, 25, 50) for g in (1, 2, 3, 5, 10)]
)


def generar_tabla(ruta: str, gpu: bool = False, casos=CASOS_TABLA, df_ghz: float = 0.01) -> dict:
    f_fino = np.arange(F_MIN_HZ, F_MAX_HZ + 1, df_ghz * 1e9)
    f_tab = np.array(FRECUENCIAS_TABLA_GHZ) * 1e9
    entradas = []
    t0 = time.perf_counter()
    for k, g in enumerate(casos):
        r = sigma_w(g, f_fino, gpu=gpu)
        fila = {'clave': r['clave'], **{k2: v for k2, v in asdict(g).items()}, 'dx_mm': round(r['dx_mm'], 4),
                'celdas': r['celdas'], 'pasos': max(r['pasos_te'], r['pasos_tm']),
                'segundos': round(r['seg_te'] + r['seg_tm'], 1)}
        for pol in ('te', 'tm'):
            sv = suavizar(f_fino, np.maximum(r[pol], 1e-30))
            fila[f'sigma_{pol}_m'] = [float(f'{x:.4g}') for x in np.interp(f_tab, f_fino, sv)]
        entradas.append(fila)
        print(f'[{k + 1}/{len(casos)}] {g.clave():28s} dx={r["dx_mm"]:.3f} mm celdas={r["celdas"]:>8d} '
              f'pasos={fila["pasos"]:>6d} {fila["segundos"]:6.1f} s  σ_te(2.44)={np.interp(2.44e9, f_fino, r["te"]):.3e} m', flush=True)
    tabla = {
        'version': 1,
        'generado': time.strftime('%Y-%m-%d'),
        'herramienta': 'herramientas/rf_onda_completa/fdtd_juntas.py (FDTD 2D Yee + CPML, propio)',
        'magnitud': 'sigma_w: ancho de transmisión por metro de junta (m) = P_transmitida por metro / S_incidente; '
                    'te = E perpendicular a los bordes (modo TEM, fuga), tm = E paralelo (bajo corte). '
                    'Incidencia normal, conductor perfecto, promedio en ±5 % de f.',
        'f_GHz': FRECUENCIAS_TABLA_GHZ,
        'segundos_total': round(time.perf_counter() - t0, 1),
        'backend': 'cupy' if (gpu and _xp(True) is not np) else 'numpy',
        'casos': entradas,
    }
    os.makedirs(os.path.dirname(os.path.abspath(ruta)), exist_ok=True)
    with open(ruta, 'w', encoding='utf-8') as fh:
        json.dump(tabla, fh, ensure_ascii=False, separators=(',', ':'))
        fh.write('\n')
    return tabla


def estimar(casos=CASOS_TABLA, df_ghz: float = 0.01, mceldas_s_cpu: float | None = None, mceldas_s_gpu: float = 1500.0):
    """Celdas, pasos y tiempo estimado por caso. Mide el rendimiento de esta máquina con un caso corto."""
    if mceldas_s_cpu is None:
        g = Geometria('rendija', gap_mm=5, prof_mm=2)
        m = construir_malla(g)
        r = correr(m, 'te', np.array([2.44e9]), pasos_max=400, tol=0)
        mceldas_s_cpu = r.celdas * r.pasos / r.segundos / 1e6
    print(f'Rendimiento medido aquí (numpy, 1 hilo): {mceldas_s_cpu:.1f} Mceldas·paso/s; GPU supuesto {mceldas_s_gpu:.0f}')
    tot = 0.0
    for g in casos:
        m = construir_malla(g)
        # pasos ≈ recorrido de 40 cm de luz (el pulso + la resonancia de las juntas largas) / (c·Δt)
        dt = 0.99 / (C0 * math.sqrt(2) / m.dx)
        pasos = int(4.0e-9 / dt)
        s = 2 * 2 * m.nx * m.ny * pasos / (mceldas_s_cpu * 1e6)  # 2 polarizaciones; la referencia es despreciable
        tot += s
        print(f'{g.clave():28s} dx={m.dx * 1e3:.3f} mm  {m.nx}×{m.ny} = {m.nx * m.ny / 1e6:.2f} M celdas, ~{pasos} pasos, ~{s / 60:.1f} min CPU')
    print(f'Total tabla ({len(casos)} casos × 2 pol.): ~{tot / 60:.0f} min en CPU (1 hilo), ~{tot * mceldas_s_cpu / mceldas_s_gpu / 60:.1f} min en GPU')
    return mceldas_s_cpu


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--caso', choices=['rendija', 'traslape'])
    ap.add_argument('--gap', type=float, default=3.0, help='gap (mm)')
    ap.add_argument('--prof', type=float, default=50.0, help='profundidad de la rendija (mm)')
    ap.add_argument('--traslape', type=float, default=25.0, help='traslape (mm)')
    ap.add_argument('--tabla', help='ruta del JSON de la tabla completa')
    ap.add_argument('--gpu', action='store_true', help='usar CuPy (GPU NVIDIA)')
    ap.add_argument('--estimar', action='store_true')
    ap.add_argument('--parte', help='k/n: corre sólo la parte k de n de la tabla (para paralelizar en varios procesos)')
    ap.add_argument('--unir', nargs='+', help='une JSON parciales (--parte) en --tabla')
    a = ap.parse_args(argv)
    if a.estimar:
        estimar()
        return
    if a.tabla and a.unir:
        partes = [json.load(open(r, encoding='utf-8')) for r in a.unir]
        orden = {g.clave(): k for k, g in enumerate(CASOS_TABLA)}
        tabla = partes[0]
        tabla['casos'] = sorted([c for p in partes for c in p['casos']], key=lambda c: orden.get(c['clave'], 999))
        tabla['segundos_total'] = round(sum(p['segundos_total'] for p in partes), 1)
        with open(a.tabla, 'w', encoding='utf-8') as fh:
            json.dump(tabla, fh, ensure_ascii=False, separators=(',', ':'))
            fh.write('\n')
        print(f'{len(tabla["casos"])} casos → {a.tabla}')
        return
    if a.tabla:
        casos = CASOS_TABLA
        if a.parte:
            k, n = (int(v) for v in a.parte.split('/'))
            casos = CASOS_TABLA[k - 1::n]
        generar_tabla(a.tabla, gpu=a.gpu, casos=casos)
        return
    if a.caso:
        g = Geometria(a.caso, gap_mm=a.gap, prof_mm=a.prof, traslape_mm=a.traslape)
        f = np.array([0.611, 1.413, 2.44, 3.45, 5.0, 5.5, 6.5]) * 1e9
        r = sigma_w(g, np.arange(F_MIN_HZ, F_MAX_HZ + 1, 0.01e9), gpu=a.gpu)
        ff = np.arange(F_MIN_HZ, F_MAX_HZ + 1, 0.01e9)
        print(f'{g.clave()}  dx = {r["dx_mm"]:.3f} mm, {r["celdas"]} celdas, pasos TE/TM {r["pasos_te"]}/{r["pasos_tm"]}, '
              f'{r["seg_te"] + r["seg_tm"]:.1f} s')
        for fk in f:
            te = np.interp(fk, ff, suavizar(ff, r['te'])); tm = np.interp(fk, ff, suavizar(ff, r['tm']))
            print(f'  {fk / 1e9:5.3f} GHz  σ_TE = {te:.3e} m  σ_TM = {tm:.3e} m  (λ/π = {C0 / fk / math.pi:.3e} m)')
        return
    ap.print_help()


if __name__ == '__main__':
    main()
