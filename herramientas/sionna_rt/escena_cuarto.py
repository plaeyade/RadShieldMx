#!/usr/bin/env python3
"""
Sionna RT (NVIDIA, Apache-2.0) para el cuarto plomado de RadShield-MX: mapa de cobertura por trazado de rayos
(reflexión, transmisión y, opcionalmente, difracción) a partir de la escena esquemática que exporta el Mapa RF 3D.

Bandera del front: VITE_RF_SIONNA_MEDICIONES (apagada por omisión). Documentación: docs/RF-SIONNA-RT.md.

Entrada: JSON «escena RadShield» (Mapa RF 3D → «Exportar escena para Sionna», o ejemplo_cuarto_i131.json):
    paredes con sus capas (material, espesor), altura del plafón, losas, emisores por servicio y la malla.
Salida: CSV  x_m,y_m,z_m,nivel_dBm,servicio,fuente  (mismo origen y ejes que el plano de RadShield), que el diálogo
importa en «Comparar con malla externa» para medir sesgo y RMSE contra el modelo multi-pared.

Cómo se arma la escena
  · Cada muro es UN plano (cuadrilátero de dos caras) en su eje, de la altura del muro. Sionna modela la
    transmisión de cada superficie como una lámina del espesor del material (ITU-R P.2040), así que una caja
    contaría el muro dos veces.
  · Material por muro: si tiene una capa conductora (plomo, acero) manda esa capa (σ del metal, su espesor); si sólo
    tiene dieléctricos se usa la capa más gruesa con el espesor total. η' y σ salen de ITU-R P.2040-3 Tabla 3
    evaluadas a la frecuencia de cada capa (las mismas fórmulas que src/lib/rf/materialesRF.ts), también por
    debajo de 1 GHz (extrapolación, igual que el front).
  · Plafón y piso: un plano cada uno sobre la huella del edificio.
  · Ejes: Sionna usa z hacia arriba y un sistema derecho; el plano de RadShield tiene y hacia abajo. Se usa
    X = x_m, Y = −y_m y se deshace al exportar.
  · Emisor exterior (radiobase, torre): transmisor a 40 m en la dirección de llegada; su potencia se ajusta para que
    el nivel en espacio libre en el centro del edificio sea el «nivel en fachada» del front.

Uso (CPU o GPU; con GPU NVIDIA se elige sola la variante cuda):
    python escena_cuarto.py ejemplo_cuarto_i131.json --salida sionna_cuarto.csv
    python escena_cuarto.py escena.json --servicios wifi24,wifi5,ble --profundidad 6 --muestras 5e6 --difraccion
"""
from __future__ import annotations

import argparse
import json
import math
import os
import sys
import tempfile
import time

import numpy as np

C0 = 299_792_458.0

# ITU-R P.2040-3 Tabla 3 (mismos valores que src/lib/rf/materialesRF.ts): η' = a·f^b, σ = c·f^d, f en GHz.
P2040 = {
    'concreto': (5.24, 0.0, 0.0462, 0.7822),
    'ladrillo': (3.91, 0.0, 0.0238, 0.16),
    'yeso': (2.73, 0.0, 0.0085, 0.9395),
    'madera': (1.99, 0.0, 0.0047, 1.0718),
    'vidrio': (6.31, 0.0, 0.0036, 1.3394),
    'vidrio_plomado': (9.5, 0.0, 0.0036, 1.3394),
}
CONDUCTORES = {'plomo': 4.8e6, 'acero': 1e7}
AGUA = (78.0, 12.0)  # η', η'' a 2.45 GHz


def material_radio(capas: list[dict], f_ghz: float) -> tuple[str, float, float, float]:
    """(clave, η', σ [S/m], espesor [m]) de una pared para Sionna."""
    cond = [c for c in capas if c['material'] in CONDUCTORES and c['espesor_mm'] > 0]
    if cond:
        c = max(cond, key=lambda c: c['espesor_mm'])
        return (f"{c['material']}_{c['espesor_mm']:g}", 1.0, CONDUCTORES[c['material']], c['espesor_mm'] / 1000)
    diel = [c for c in capas if c['espesor_mm'] > 0]
    if not diel:
        return ('aire', 1.0, 0.0, 0.001)
    c = max(diel, key=lambda c: c['espesor_mm'])
    total = sum(x['espesor_mm'] for x in diel) / 1000
    if c['material'] == 'agua':
        eta_p, eta_s = AGUA
        sigma = eta_s * f_ghz / 17.98
    else:
        a, b, cc, d = P2040.get(c['material'], P2040['concreto'])
        eta_p, sigma = a * f_ghz ** b, cc * f_ghz ** d
    return (f"{c['material']}_{total * 1000:g}", eta_p, sigma, total)


def quad_ply(ruta: str, p: list[tuple[float, float, float]]):
    """Cuadrilátero (2 triángulos) en PLY ASCII."""
    with open(ruta, 'w', encoding='ascii') as fh:
        fh.write('ply\nformat ascii 1.0\nelement vertex 4\nproperty float x\nproperty float y\nproperty float z\n'
                 'element face 2\nproperty list uchar int vertex_indices\nend_header\n')
        fh.writelines(f'{v[0]:.6f} {v[1]:.6f} {v[2]:.6f}\n' for v in p)
        fh.write('3 0 1 2\n3 0 2 3\n')


def escribir_escena(esc: dict, f_ghz: float, carpeta: str) -> str:
    """Escribe PLY + XML de Mitsuba con materiales «radio-material» de Sionna. Devuelve la ruta del XML."""
    mats: dict[str, tuple[float, float, float]] = {}
    shapes = []
    techo = esc['techo_m']
    for k, w in enumerate(esc['paredes']):
        clave, eta, sig, t = material_radio(w['capas'], f_ghz)
        mats[clave] = (eta, sig, t)
        h = w.get('altura_m') or techo
        x1, y1, x2, y2 = w['x1'], -w['y1'], w['x2'], -w['y2']
        ruta = os.path.join(carpeta, f'muro_{k}.ply')
        quad_ply(ruta, [(x1, y1, 0), (x2, y2, 0), (x2, y2, h), (x1, y1, h)])
        shapes.append((ruta, clave))
    hu = esc['huella']
    for nombre, z, losa in (('techo', techo, esc.get('losaTecho')), ('piso', 0.0, esc.get('losaPiso'))):
        if not losa:
            continue
        clave, eta, sig, t = material_radio(losa['capas'], f_ghz)
        mats[clave] = (eta, sig, t)
        ruta = os.path.join(carpeta, f'{nombre}.ply')
        quad_ply(ruta, [(hu['x0'], -hu['y0'], z), (hu['x1'], -hu['y0'], z), (hu['x1'], -hu['y1'], z), (hu['x0'], -hu['y1'], z)])
        shapes.append((ruta, clave))
    xml = ['<scene version="2.1.0">', '  <integrator type="path"/>']
    for clave, (eta, sig, t) in mats.items():
        xml.append(f'  <bsdf type="radio-material" id="mat-{clave}">'
                   f'<float name="relative_permittivity" value="{eta:.6g}"/>'
                   f'<float name="conductivity" value="{sig:.6g}"/>'
                   f'<float name="thickness" value="{t:.6g}"/></bsdf>')
    for ruta, clave in shapes:
        xml.append(f'  <shape type="ply" id="{os.path.splitext(os.path.basename(ruta))[0]}">'
                   f'<string name="filename" value="{os.path.basename(ruta)}"/>'
                   f'<boolean name="face_normals" value="true"/><ref id="mat-{clave}" name="bsdf"/></shape>')
    xml.append('</scene>')
    ruta_xml = os.path.join(carpeta, 'escena.xml')
    with open(ruta_xml, 'w', encoding='utf-8') as fh:
        fh.write('\n'.join(xml))
    return ruta_xml


def fspl_db(d_m: float, f_ghz: float) -> float:
    return 20 * math.log10(4 * math.pi * d_m * f_ghz * 1e9 / C0)


def correr_servicio(esc: dict, em: dict, args) -> list[tuple[float, float, float, float]]:
    import mitsuba as mi
    from sionna.rt import PlanarArray, RadioMapSolver, Transmitter, load_scene

    f_ghz = em['f_MHz'] / 1000
    with tempfile.TemporaryDirectory() as tmp:
        # Fusionar las formas del mismo material y quitar vértices repetidos: así las esquinas entre muros son cuñas
        # (aristas compartidas) para la difracción, como en el cuarto real.
        scene = load_scene(escribir_escena(esc, f_ghz, tmp), merge_shapes=True, remove_duplicate_vertices=True)
    scene.frequency = f_ghz * 1e9
    scene.tx_array = PlanarArray(num_rows=1, num_cols=1, pattern='iso', polarization='V')
    scene.rx_array = PlanarArray(num_rows=1, num_cols=1, pattern='iso', polarization='V')
    hu = esc['huella']
    cx, cy = (hu['x0'] + hu['x1']) / 2, (hu['y0'] + hu['y1']) / 2
    if em['tipo'] == 'interior':
        pos = [em['x_m'], -em['y_m'], em['z_m']]
        p_dbm = em['pire_dBm']
    else:
        az, el = math.radians(em['azimut_deg']), math.radians(em['elevacion_deg'])
        D = 40.0  # a 40 m el frente de onda es casi plano en el cuarto y llegan rayos suficientes a cada celda
        dx, dy = math.sin(az), -math.cos(az)  # dirección en el plano (y hacia abajo = sur)
        pos = [cx + D * math.cos(el) * dx, -(cy + D * math.cos(el) * dy), (esc['techo_m'] / 2) + D * math.sin(el)]
        p_dbm = em['nivelFachada_dBm'] + fspl_db(D, f_ghz)
    scene.add(Transmitter(name='tx', position=mi.Point3f(*pos), power_dbm=p_dbm))
    m = esc['malla']
    ancho, alto = m['x1_m'] - m['x0_m'], m['y1_m'] - m['y0_m']
    celda = m['celda_m']
    solver = RadioMapSolver()
    filas = []
    for z in m['alturas_m']:
        rm = solver(scene, center=mi.Point3f(m['x0_m'] + ancho / 2, -(m['y0_m'] + alto / 2), z),
                    orientation=mi.Point3f(0, 0, 0), size=mi.Point2f(ancho, alto), cell_size=mi.Point2f(celda, celda),
                    samples_per_tx=int(args.muestras), max_depth=args.profundidad, refraction=True,
                    diffraction=args.difraccion, edge_diffraction=args.aristas_libres)
        g = np.array(rm.path_gain)[0]          # [celdas_y, celdas_x]
        centros = np.array(rm.cell_centers)    # [celdas_y, celdas_x, 3]
        for j in range(g.shape[0]):
            for i in range(g.shape[1]):
                X, Y, _ = centros[j, i]
                # Sin rayos (p. ej. dentro de un cuarto plomado sin juntas modeladas): −200 dBm = «sin señal».
                nivel = p_dbm + 10 * math.log10(g[j, i]) - em.get('perdidaCuerpo_dB', 0.0) if g[j, i] > 0 else -200.0
                filas.append((float(X), float(-Y), float(z), nivel))
    return filas


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('escena', help='JSON de escena exportado por RadShield')
    ap.add_argument('--salida', default='sionna_rt_malla.csv')
    ap.add_argument('--servicios', help='lista separada por comas (por omisión, todos los emisores de la escena)')
    ap.add_argument('--profundidad', type=int, default=5, help='rebotes máximos (reflexión + transmisión)')
    ap.add_argument('--muestras', type=float, default=2e6, help='rayos por transmisor')
    ap.add_argument('--difraccion', action='store_true', help='difracción en cuñas (esquinas entre muros; más lento)')
    ap.add_argument('--aristas-libres', action='store_true',
                    help='también en aristas libres (borde superior de cada muro, que en el cuarto real toca la losa: '
                         'sólo para mamparas o muros que no llegan al plafón)')
    ap.add_argument('--exportar-escena', metavar='CARPETA',
                    help='además, guarda la malla geométrica de la escena (escena.xml de Mitsuba + un PLY por muro y '
                         'losa, con sus radio-materiales) en CARPETA/<servicio>/, para abrirla en Blender o MeshLab')
    ap.add_argument('--solo-exportar', action='store_true', help='sólo exporta la escena (no necesita Sionna ni GPU)')
    args = ap.parse_args(argv)
    with open(args.escena, encoding='utf-8') as fh:
        esc = json.load(fh)
    sel = set(args.servicios.split(',')) if args.servicios else None
    if args.exportar_escena:
        for em in esc['emisores']:
            if sel and em['servicio'] not in sel:
                continue
            carpeta = os.path.join(args.exportar_escena, em['servicio'])
            os.makedirs(carpeta, exist_ok=True)
            print(f'Escena {em["servicio"]} ({em["f_MHz"]:.0f} MHz): {escribir_escena(esc, em["f_MHz"] / 1000, carpeta)}')
    if args.solo_exportar:
        return 0
    import mitsuba as mi
    import sionna.rt
    t0 = time.perf_counter()
    with open(args.salida, 'w', encoding='utf-8', newline='\n') as out:
        out.write(f'# Sionna RT {getattr(sionna.rt, "__version__", "?")} ({mi.variant()}), escena «{esc.get("nombre", "")}», '
                  f'profundidad {args.profundidad}, {args.muestras:.0e} rayos, difracción {"sí" if args.difraccion else "no"}\n')
        out.write('x_m,y_m,z_m,nivel_dBm,servicio,fuente\n')
        for em in esc['emisores']:
            if sel and em['servicio'] not in sel:
                continue
            t = time.perf_counter()
            filas = correr_servicio(esc, em, args)
            out.writelines(f'{x:.3f},{y:.3f},{z:.2f},{v:.2f},{em["servicio"]},sionna\n' for x, y, z, v in filas)
            print(f'{em["servicio"]:10s} {em["f_MHz"]:7.1f} MHz  {len(filas):6d} celdas  {time.perf_counter() - t:6.1f} s', flush=True)
    print(f'Listo: {args.salida} ({time.perf_counter() - t0:.1f} s, variante {mi.variant()})')


if __name__ == '__main__':
    sys.exit(main())
