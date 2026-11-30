"""Pruebas del armado de escena para Sionna RT (no requieren Sionna salvo la última, que se omite si no está)."""
import importlib.util
import json
import os
import sys
import xml.etree.ElementTree as ET

import pytest

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(AQUI))
from escena_cuarto import escribir_escena, material_radio

EJEMPLO = os.path.join(AQUI, '..', 'ejemplo_cuarto_i131.json')


def test_conductor_manda_sobre_el_concreto():
    clave, eta, sigma, t = material_radio([{'material': 'concreto', 'espesor_mm': 150}, {'material': 'plomo', 'espesor_mm': 10}], 2.44)
    assert clave.startswith('plomo') and sigma == pytest.approx(4.8e6) and t == pytest.approx(0.01)


def test_dielectrico_usa_p2040_a_la_frecuencia():
    _, eta, sigma, t = material_radio([{'material': 'concreto', 'espesor_mm': 200}], 2.44)
    assert eta == pytest.approx(5.24)
    assert sigma == pytest.approx(0.0462 * 2.44 ** 0.7822)
    assert t == pytest.approx(0.2)


def test_xml_un_plano_por_muro_y_losas(tmp_path):
    esc = json.load(open(EJEMPLO, encoding='utf-8'))
    ruta = escribir_escena(esc, 2.44, str(tmp_path))
    raiz = ET.parse(ruta).getroot()
    shapes = raiz.findall('shape')
    assert len(shapes) == len(esc['paredes']) + 2
    for s in shapes:
        assert (tmp_path / s.find('string').get('value')).exists()
    assert all(b.get('type') == 'radio-material' for b in raiz.findall('bsdf'))


@pytest.mark.skipif(importlib.util.find_spec('sionna') is None, reason='Sionna RT no instalado')
def test_sionna_dentro_del_cuarto_plomado_no_llegan_rayos(tmp_path):
    from escena_cuarto import main
    esc = json.load(open(EJEMPLO, encoding='utf-8'))
    esc['emisores'] = [e for e in esc['emisores'] if e['servicio'] == 'wifi24']
    esc['malla']['alturas_m'] = [1.25]
    p = tmp_path / 'e.json'
    p.write_text(json.dumps(esc), encoding='utf-8')
    out = tmp_path / 'o.csv'
    main([str(p), '--salida', str(out), '--muestras', '2e5'])
    filas = [l.split(',') for l in out.read_text(encoding='utf-8').splitlines()[2:]]
    hu = esc['huella']
    dentro = [float(f[3]) for f in filas if 2.3 < float(f[0]) < 5.7 and 2.3 < float(f[1]) < 6.2]
    fuera = [float(f[3]) for f in filas if float(f[1]) > hu['y1'] + 0.3]
    assert dentro and all(v <= -199 for v in dentro)  # sin juntas, el plomo no deja pasar nada
    assert fuera and max(fuera) > -60                 # en el pasillo, el AP se ve


def test_exportar_escena_sin_sionna(tmp_path):
    """--solo-exportar escribe la malla geométrica (XML + PLY) por servicio sin importar Sionna."""
    import escena_cuarto as ec
    ejemplo = os.path.join(os.path.dirname(__file__), '..', 'ejemplo_cuarto_i131.json')
    assert ec.main([ejemplo, '--exportar-escena', str(tmp_path), '--solo-exportar', '--servicios', 'ble']) == 0
    xml = tmp_path / 'ble' / 'escena.xml'
    assert xml.exists()
    assert len(list((tmp_path / 'ble').glob('*.ply'))) >= 4
