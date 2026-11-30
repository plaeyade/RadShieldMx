"""Convertidor de barridos de analizador de espectro al CSV del protocolo (sin dependencias externas)."""
import csv
import math
import os
import sys

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(AQUI))
import espectro_a_protocolo as ep  # noqa: E402


def _barrido(ruta, filas, sep=','):
    with open(ruta, 'w', encoding='utf-8') as fh:
        fh.write('# RF Explorer for Windows\nFrequency (MHz)' + sep + 'Level (dBm)\n')
        for f, v in filas:
            fh.write(f'{f}{sep}{v}\n')


def test_lee_hz_y_coma_decimal(tmp_path):
    r = tmp_path / 'b.csv'
    r.write_text('Frecuencia;Nivel\n2400000000;-70,5\n2440000000;-60,0\n', encoding='utf-8')
    pares = ep.leer_barrido(str(r))
    assert pares[1] == (2440.0, -60.0)


def test_pico_y_potencia_de_canal(tmp_path):
    r = tmp_path / 'b.csv'
    _barrido(r, [(2399, -20), (2410, -70), (2440, -60), (2470, -70), (2500, -10)])
    pares = ep.leer_barrido(str(r))
    assert ep.nivel_banda(pares, 2400, 2483.5, 'pico') == -60
    esperado = 10 * math.log10(2 * 10 ** -7 + 10 ** -6)
    assert abs(ep.nivel_banda(pares, 2400, 2483.5, 'potencia') - esperado) < 1e-9


def test_salida_con_columnas_del_importador(tmp_path):
    b1, b2 = tmp_path / 'P01_0.csv', tmp_path / 'P01_90.csv'
    _barrido(b1, [(608.5, -80), (612, -75)])
    _barrido(b2, [(608.5, -82), (612, -77)])
    mapa = tmp_path / 'puntos.csv'
    mapa.write_text('archivo,punto_id,x_m,y_m,z_m,orientacion_deg,repeticion,puerta\n'
                    'P01_0.csv,P01,1.2,0.8,1.0,0,1,cerrada\nP01_90.csv,P01,1.2,0.8,1.0,90,1,cerrada\n', encoding='utf-8')
    salida = tmp_path / 'm.csv'
    assert ep.main(['--mapa', str(mapa), '--banda', '608-614', '--servicio', 'wmts608', '--metodo', 'pico', '--salida', str(salida)]) == 0
    with open(salida, encoding='utf-8') as fh:
        filas = list(csv.DictReader(fh))
    assert list(filas[0].keys()) == ep.COLUMNAS
    assert [f['valor_dBm'] for f in filas] == ['-75.0', '-77.0']
    assert filas[1]['orientacion_deg'] == '90' and filas[0]['servicio'] == 'wmts608'
