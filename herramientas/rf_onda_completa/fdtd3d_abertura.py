#!/usr/bin/env python3
"""
FDTD 3D (Yee + CPML, propio, numpy/CuPy) de UNA abertura rectangular en un muro conductor: pasacables cuadrado,
ducto, o un tramo de rendija de longitud finita. Complementa al 2D (fdtd_juntas.py), que vale para juntas largas.

Calcula el **área de transmisión** A_t(f) = P_transmitida / S_incidente (m²) con incidencia normal y E paralelo al
lado «a» (eje y). El front (src/lib/rf/fugaJuntas.ts) usa para el pasacables la fórmula analítica de guía bajo corte;
este script sirve para comprobarla y para geometrías que la fórmula no cubre (ductos rectangulares, rendijas cortas).

    python fdtd3d_abertura.py --a 40 --b 40 --espesor 60          # pasacables/ducto de 40 × 40 mm, 60 mm de largo
    python fdtd3d_abertura.py --a 3 --b 200 --espesor 2 --dx 1   # rendija de 3 mm × 200 mm en lámina de 2 mm
    python fdtd3d_abertura.py ... --gpu                           # CuPy (GPU NVIDIA)
    python fdtd3d_abertura.py --a 1000 --b 2100 --espesor 50 --estimar   # sólo celdas, memoria y tiempo

Periodicidad en y, z con CPML en los bordes (la onda plana incidente no varía en y, z y no la toca la CPML; lo que
difracta la abertura sí se absorbe), CPML en x, PEC en escalera, fuente de lámina de corriente J_y.
"""
from __future__ import annotations

import argparse
import sys
import math
import time

import numpy as np
from fdtd_juntas import C0, EPS0, ETA0, MU0, _perfil, _pulso, _xp


def construir(a_mm: float, b_mm: float, t_mm: float, dx: float, margen_mm: float = 40.0, npml: int = 12):
    c = lambda mm: max(1, int(round(mm * 1e-3 / dx)))
    na, nb, nt = c(a_mm), c(b_mm), c(t_mm)
    ny = na + 2 * c(margen_mm) + 2 * npml
    nz = nb + 2 * c(margen_mm) + 2 * npml
    frente, atras = c(12), c(12)
    nx = 2 * npml + frente + nt + atras
    met = np.zeros((nx, ny, nz), dtype=bool)
    x0 = npml + frente
    met[x0:x0 + nt] = True
    j0, k0 = (ny - na) // 2, (nz - nb) // 2
    met[x0:x0 + nt, j0:j0 + na, k0:k0 + nb] = False
    return met, npml + 3, x0 + nt + 3, npml


def correr3d(met: np.ndarray, i_src: int, i_med: int, npml: int, dx: float, f_hz: np.ndarray, dt: float, gpu=False,
             pasos_max=20000, tol=1e-6):
    xp = _xp(gpu)
    nx, ny, nz = met.shape
    tau = 1 / (math.pi * math.sqrt(2) * 2.2e9)
    src = _pulso(tau, 5 * tau)
    ce, ch = dt / (EPS0 * dx), dt / (MU0 * dx)

    def perf(n_nodos, n, medio, eje):
        if n <= 2 * npml:
            b, c = np.ones(n_nodos), np.zeros(n_nodos)
        else:
            b, c = _perfil(n_nodos, n, npml, medio, dx, dt)
        sh = [1, 1, 1]; sh[eje] = n_nodos
        return xp.asarray(b.reshape(sh)), xp.asarray(c.reshape(sh))
    bxe, cxe = perf(nx + 1, nx, False, 0); bxh, cxh = perf(nx, nx, True, 0)
    bye, cye = perf(ny, ny, False, 1); byh, cyh = perf(ny, ny, True, 1)
    bze, cze = perf(nz, nz, False, 2); bzh, czh = perf(nz, nz, True, 2)
    Z = lambda *s: xp.zeros(s)
    Ex, Ey, Ez = Z(nx, ny, nz), Z(nx + 1, ny, nz), Z(nx + 1, ny, nz)
    Hx, Hy, Hz = Z(nx + 1, ny, nz), Z(nx, ny, nz), Z(nx, ny, nz)
    # ψ de la CPML: uno por término de derivada
    p = {k: Z(*s) for k, s in {
        'exy': (nx, ny, nz), 'exz': (nx, ny, nz), 'eyz': (nx + 1, ny, nz), 'eyx': (nx + 1, ny, nz),
        'ezx': (nx + 1, ny, nz), 'ezy': (nx + 1, ny, nz), 'hxy': (nx + 1, ny, nz), 'hxz': (nx + 1, ny, nz),
        'hyz': (nx, ny, nz), 'hyx': (nx, ny, nz), 'hzx': (nx, ny, nz), 'hzy': (nx, ny, nz)}.items()}
    m = xp.asarray(met)
    r = lambda A, s, ax: xp.roll(A, s, axis=ax)
    m_ex = m | r(m, 1, 1); m_ex = m_ex | r(m_ex, 1, 2)
    cel = xp.zeros((nx + 2, ny, nz), dtype=bool); cel[1:-1] = m
    mxx = cel[1:] | cel[:-1]
    m_ey = mxx | r(mxx, 1, 2); m_ez = mxx | r(mxx, 1, 1)
    m_ey[0] = m_ey[-1] = True; m_ez[0] = m_ez[-1] = True
    w = xp.asarray(2 * math.pi * f_hz)
    nf = len(f_hz)
    D = {k: xp.zeros((nf, ny, nz), dtype=complex) for k in ('ey', 'hz', 'ez', 'hy')}
    t_min = 12 * tau + 3 * (nx + ny + nz) * dx / C0
    pico, n = 0.0, 0
    t0 = time.perf_counter()
    for n in range(pasos_max):
        t = n * dt
        # E
        d = Hz - r(Hz, 1, 1); p['exy'] = bye * p['exy'] + cye * d; Ex += ce * (d + p['exy'])
        d = Hy - r(Hy, 1, 2); p['exz'] = bze * p['exz'] + cze * d; Ex -= ce * (d + p['exz'])
        d = Hx - r(Hx, 1, 2); p['eyz'] = bze * p['eyz'] + cze * d; Ey += ce * (d + p['eyz'])
        d = Hz[1:] - Hz[:-1]; p['eyx'][1:-1] = bxe[1:-1] * p['eyx'][1:-1] + cxe[1:-1] * d; Ey[1:-1] -= ce * (d + p['eyx'][1:-1])
        d = Hy[1:] - Hy[:-1]; p['ezx'][1:-1] = bxe[1:-1] * p['ezx'][1:-1] + cxe[1:-1] * d; Ez[1:-1] += ce * (d + p['ezx'][1:-1])
        d = Hx - r(Hx, 1, 1); p['ezy'] = bye * p['ezy'] + cye * d; Ez -= ce * (d + p['ezy'])
        Ey[i_src] -= (dt / EPS0) * src(t + 0.5 * dt) / dx
        Ex[m_ex] = 0.0; Ey[m_ey] = 0.0; Ez[m_ez] = 0.0
        # H
        d = r(Ez, -1, 1) - Ez; p['hxy'] = byh * p['hxy'] + cyh * d; Hx -= ch * (d + p['hxy'])
        d = r(Ey, -1, 2) - Ey; p['hxz'] = bzh * p['hxz'] + czh * d; Hx += ch * (d + p['hxz'])
        d = r(Ex, -1, 2) - Ex; p['hyz'] = bzh * p['hyz'] + czh * d; Hy -= ch * (d + p['hyz'])
        d = Ez[1:] - Ez[:-1]; p['hyx'] = bxh * p['hyx'] + cxh * d; Hy += ch * (d + p['hyx'])
        d = Ey[1:] - Ey[:-1]; p['hzx'] = bxh * p['hzx'] + cxh * d; Hz -= ch * (d + p['hzx'])
        d = r(Ex, -1, 1) - Ex; p['hzy'] = byh * p['hzy'] + cyh * d; Hz += ch * (d + p['hzy'])
        fase = xp.exp(-1j * w * ((n + 1) * dt))[:, None, None]
        D['ey'] += fase * Ey[i_med][None]; D['ez'] += fase * Ez[i_med][None]
        D['hz'] += fase * (0.5 * (Hz[i_med - 1] + Hz[i_med]))[None]
        D['hy'] += fase * (0.5 * (Hy[i_med - 1] + Hy[i_med]))[None]
        if n % 100 == 0:
            en = float(xp.sum(Ex ** 2) + xp.sum(Ey ** 2) + xp.sum(Ez ** 2) + ETA0 ** 2 * (xp.sum(Hx ** 2) + xp.sum(Hy ** 2) + xp.sum(Hz ** 2)))
            pico = max(pico, en)
            if t > t_min and en < tol * pico:
                break
    flujo = xp.real(xp.sum(D['ey'] * xp.conj(D['hz']) - D['ez'] * xp.conj(D['hy']), axis=(1, 2))) * dx * dx
    flujo = flujo.get() if hasattr(flujo, 'get') else np.asarray(flujo)
    return flujo, n + 1, time.perf_counter() - t0


def area_transmision(a_mm, b_mm, t_mm, f_hz, dx=None, gpu=False):
    dx = dx or min(a_mm, b_mm, 20.0) * 1e-3 / 4
    dx = min(dx, C0 / 7e9 / 20)
    met, i_s, i_m, npml = construir(a_mm, b_mm, t_mm, dx)
    dt = 0.99 * dx / (C0 * math.sqrt(3))
    nx = met.shape[0]
    ref, _, _ = correr3d(np.zeros((nx, 1, 1), dtype=bool), i_s, i_m, npml, dx, f_hz, dt, gpu=gpu)
    s_inc = ref / (dx * dx)
    fl, pasos, seg = correr3d(met, i_s, i_m, npml, dx, f_hz, dt, gpu=gpu)
    return {'A_m2': fl / s_inc, 'celdas': int(met.size), 'pasos': pasos, 'segundos': seg, 'dx_mm': dx * 1e3, 'forma': met.shape}


def main(argv=None):
    # En Windows, con la salida redirigida, Python usa cp1252 y no puede imprimir «σ» ni «λ».
    for flujo in (sys.stdout, sys.stderr):
        if hasattr(flujo, 'reconfigure'):
            flujo.reconfigure(encoding='utf-8', errors='replace')
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--a', type=float, required=True, help='lado de la abertura en y, paralelo a E (mm)')
    ap.add_argument('--b', type=float, required=True, help='lado en z (mm)')
    ap.add_argument('--espesor', type=float, required=True, help='largo del tubo o espesor del muro (mm)')
    ap.add_argument('--dx', type=float, help='celda (mm); por omisión min(lado/4, λ(7 GHz)/20)')
    ap.add_argument('--gpu', action='store_true')
    ap.add_argument('--estimar', action='store_true', help='sólo imprime celdas, memoria y tiempo estimado')
    a = ap.parse_args(argv)
    dx = (a.dx or min(a.a, a.b, 20.0) / 4) * 1e-3
    dx = min(dx, C0 / 7e9 / 20)
    if a.estimar:
        met, *_ = construir(a.a, a.b, a.espesor, dx)
        n = met.size
        dt = 0.99 * dx / (C0 * math.sqrt(3))
        pasos = int(3 * sum(met.shape) * dx / C0 / dt + 12 / (math.pi * math.sqrt(2) * 2.2e9) / dt)
        mem = n * 8 * (6 + 12) / 1e9
        print(f'{met.shape} = {n / 1e6:.1f} M celdas, ~{mem:.1f} GB (float64), ~{pasos} pasos; '
              f'~{n * pasos / 30e6 / 60:.0f} min CPU numpy (30 Mceldas·paso/s), ~{n * pasos / 2e9 / 60:.1f} min GPU (2 Gceldas·paso/s)')
        return
    f = np.array([0.611, 1.413, 2.44, 3.45, 5.0, 5.5, 6.5]) * 1e9
    r = area_transmision(a.a, a.b, a.espesor, f, dx=dx, gpu=a.gpu)
    print(f'abertura {a.a:g} × {a.b:g} mm, espesor {a.espesor:g} mm: dx = {r["dx_mm"]:.2f} mm, {r["forma"]} = {r["celdas"] / 1e6:.2f} M celdas, '
          f'{r["pasos"]} pasos, {r["segundos"]:.0f} s')
    for fk, A in zip(f, r['A_m2']):
        print(f'  {fk / 1e9:5.3f} GHz  A_t = {A:.3e} m²  ({10 * math.log10(max(A, 1e-30) / (a.a * a.b * 1e-6)):+.1f} dB respecto al área geométrica)')


if __name__ == '__main__':
    main()
