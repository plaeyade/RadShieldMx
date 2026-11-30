"""Convierte barridos de un analizador de espectro portátil (RF Explorer, tinySA, Siglent, R&S, Anritsu… cualquier CSV
de dos columnas frecuencia / nivel) a filas del CSV del PROTOCOLO de medición que importa el Mapa RF 3D
(src/lib/rf/medicionesProtocolo.ts, docs/RF-PROTOCOLO-MEDICION.md).

Por cada archivo de barrido toma la banda pedida y calcula el nivel del punto:
  · pico      : el máximo de la banda (dBm), para una portadora o una baliza;
  · potencia  : la potencia del canal, 10·log10(Σ 10^(P/10)) de los bins de la banda (válido si el RBW ≈ el paso del
                barrido; si no, el valor queda sobreestimado en 10·log10(RBW/paso) dB).

Uso:
  python espectro_a_protocolo.py barrido_P01.csv --banda 2400-2483.5 --servicio wifi24 --punto P01 --x 1.2 --y 0.8 --z 1.0 \
      --equipo RFExplorer6G --salida mediciones.csv
  python espectro_a_protocolo.py --mapa puntos.csv --banda 608-614 --servicio wmts608 --salida mediciones.csv
    (puntos.csv: archivo,punto_id,x_m,y_m,z_m[,orientacion_deg,repeticion,puerta])
Si el archivo de salida existe, agrega filas sin repetir el encabezado.
"""
from __future__ import annotations

import argparse
import csv
import math
import os
import re
import sys
from datetime import datetime, timezone

COLUMNAS = ['fecha_hora', 'sitio', 'cuarto', 'punto_id', 'x_m', 'y_m', 'z_m', 'servicio', 'tecnologia', 'banda', 'canal',
            'celda_o_bssid', 'metrica', 'valor_dBm', 'rsrq_dB', 'sinr_dB', 'equipo', 'app', 'orientacion_deg', 'repeticion',
            'puerta', 'ocupacion', 'notas']

_NUM = re.compile(r'^[-+]?\d+(?:[.,]\d+)?(?:[eE][-+]?\d+)?$')


def leer_barrido(ruta: str) -> list[tuple[float, float]]:
    """Pares (f_MHz, dBm). Acepta «,», «;» o tabulador, decimales con coma, y frecuencias en Hz, kHz o MHz."""
    pares: list[tuple[float, float]] = []
    with open(ruta, encoding='utf-8-sig', errors='replace') as fh:
        for linea in fh:
            t = linea.strip()
            if not t or t.startswith('#'):
                continue
            partes = [p.strip() for p in re.split(r'[;\t]|,(?=\s*[-+\d])', t) if p.strip()]
            nums = [p for p in partes if _NUM.match(p)]
            if len(nums) < 2:
                continue
            f, v = float(nums[0].replace(',', '.')), float(nums[1].replace(',', '.'))
            pares.append((f, v))
    if not pares:
        raise ValueError(f'{ruta}: no hay pares frecuencia,nivel')
    fmax = max(f for f, _ in pares)
    div = 1e6 if fmax > 1e7 else 1e3 if fmax > 1e5 else 1.0  # Hz / kHz / MHz
    return [(f / div, v) for f, v in pares]


def nivel_banda(pares: list[tuple[float, float]], f0: float, f1: float, metodo: str) -> float:
    vals = [v for f, v in pares if f0 <= f <= f1]
    if not vals:
        raise ValueError(f'ningún bin en {f0}-{f1} MHz')
    if metodo == 'pico':
        return max(vals)
    return 10 * math.log10(sum(10 ** (v / 10) for v in vals))


def fila(args, archivo: str, nivel: float, punto: dict) -> dict:
    return {
        'fecha_hora': datetime.fromtimestamp(os.path.getmtime(archivo), tz=timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
        'sitio': args.sitio or '', 'cuarto': args.cuarto or '', 'punto_id': punto.get('punto_id', ''),
        'x_m': punto.get('x_m', ''), 'y_m': punto.get('y_m', ''), 'z_m': punto.get('z_m', ''),
        'servicio': args.servicio, 'tecnologia': args.tecnologia or '', 'banda': args.banda, 'canal': '',
        'celda_o_bssid': '', 'metrica': 'PICO' if args.metodo == 'pico' else 'POTENCIA_CANAL', 'valor_dBm': f'{nivel:.1f}',
        'rsrq_dB': '', 'sinr_dB': '', 'equipo': args.equipo, 'app': args.app or 'espectro_a_protocolo.py',
        'orientacion_deg': punto.get('orientacion_deg', ''), 'repeticion': punto.get('repeticion', ''),
        'puerta': punto.get('puerta', args.puerta or ''), 'ocupacion': '', 'notas': os.path.basename(archivo),
    }


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('barridos', nargs='*', help='CSV de barrido (uno por punto/orientación)')
    ap.add_argument('--mapa', help='CSV archivo,punto_id,x_m,y_m,z_m[,orientacion_deg,repeticion,puerta]')
    ap.add_argument('--banda', required=True, help='MHz, p. ej. 2400-2483.5')
    ap.add_argument('--servicio', required=True, help='id del Mapa RF 3D (wifi24, wifi5, ble, wmts608, lte700…)')
    ap.add_argument('--metodo', choices=['pico', 'potencia'], default='potencia')
    ap.add_argument('--punto', default=''), ap.add_argument('--x', default=''), ap.add_argument('--y', default=''), ap.add_argument('--z', default='')
    ap.add_argument('--orientacion', default=''), ap.add_argument('--repeticion', default='')
    ap.add_argument('--puerta', choices=['cerrada', 'abierta'])
    ap.add_argument('--equipo', default='analizador'), ap.add_argument('--app')
    ap.add_argument('--tecnologia'), ap.add_argument('--sitio'), ap.add_argument('--cuarto')
    ap.add_argument('--salida', default='mediciones_protocolo.csv')
    args = ap.parse_args(argv)
    f0, f1 = (float(x) for x in args.banda.split('-'))
    trabajos: list[tuple[str, dict]] = []
    if args.mapa:
        base = os.path.dirname(os.path.abspath(args.mapa))
        with open(args.mapa, encoding='utf-8-sig') as fh:
            for r in csv.DictReader(fh):
                ruta = r['archivo'] if os.path.isabs(r['archivo']) else os.path.join(base, r['archivo'])
                trabajos.append((ruta, r))
    for b in args.barridos:
        trabajos.append((b, {'punto_id': args.punto, 'x_m': args.x, 'y_m': args.y, 'z_m': args.z,
                             'orientacion_deg': args.orientacion, 'repeticion': args.repeticion}))
    if not trabajos:
        ap.error('sin barridos: pasa archivos o --mapa')
    nuevo = not os.path.exists(args.salida)
    with open(args.salida, 'a', encoding='utf-8', newline='') as out:
        w = csv.DictWriter(out, fieldnames=COLUMNAS)
        if nuevo:
            w.writeheader()
        for ruta, punto in trabajos:
            nivel = nivel_banda(leer_barrido(ruta), f0, f1, args.metodo)
            w.writerow(fila(args, ruta, nivel, punto))
            print(f'{os.path.basename(ruta)}: {nivel:.1f} dBm ({args.metodo}, {args.banda} MHz)')
    return 0


if __name__ == '__main__':
    sys.exit(main())
