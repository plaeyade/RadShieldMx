"""Pruebas del FDTD 3D de cuarto completo (fdtd3d_cuarto.py): normalización contra Friis en espacio libre y armado
del dominio del cuarto de ejemplo. ~15 s en CPU."""
import json
import math
import os
import sys

import numpy as np
import pytest

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(AQUI))
import fdtd3d_cuarto as F  # noqa: E402

ESCENA = os.path.join(AQUI, '..', '..', 'sionna_rt', 'ejemplo_cuarto_i131.json')


def test_espacio_libre_coincide_con_friis():
    """Dipolo en el vacío: el nivel a 0.3 y 0.5 m en el plano ecuatorial = PIRE + 20·log10(λ/4πr) (±1 dB)."""
    f = 2.44e9
    dx = F.C0 / f / 10
    nabs = 16
    n = int(1.2 / dx) + 2 * nabs
    ny, nz = n // 2 + nabs // 2, int(0.5 / dx) + 2 * nabs
    dom = F.Dominio(0, 0, 0, dx, n, ny, nz, nabs, np.zeros((n, ny, nz), np.uint8))
    src = (nabs + 4, ny // 2, nz // 2)
    r = F.correr(dom, f, src, [nz // 2], progreso=False)
    niv = F.nivel_dbm(r['E2'], r['E_ref2'], 0.0, f)[0]
    for d in (0.3, 0.5):
        i = src[0] + int(round(d / dx))
        rr = (i - src[0]) * dx
        assert niv[i, src[1]] == pytest.approx(20 * math.log10(F.C0 / f / (4 * math.pi * rr)), abs=1.0)


def test_estimacion_del_cuarto_de_ejemplo_a_lambda_10():
    esc = json.load(open(ESCENA, encoding='utf-8'))
    dom = F.construir_dominio(esc, 2.44e9, None, 'interior', (4, 4.25, 2.7), solo_forma=True)
    e = F.estimar(dom, 2.44e9)
    assert 40e6 < e['celdas'] < 75e6
    assert e['dx_mm'] == pytest.approx(12.29, abs=0.05)
    assert e['memoria_GB'] < 5


def test_dominio_grueso_plomo_continuo_y_juntas_segun_el_modo():
    esc = json.load(open(ESCENA, encoding='utf-8'))
    f = 2.44e9
    dx = F.C0 / f / 3  # grueso: sólo geometría
    dom = F.construir_dominio(esc, f, dx, 'interior', (4, 4.25, 2.7))
    # Una columna a media altura que cruza el muro sur fuera de la puerta toca plomo (PEC).
    i, j0, k = dom.indice(3.0, 6.0, 1.5)
    _, j1, _ = dom.indice(3.0, 7.0, 1.5)
    assert (dom.mat[i, j0:j1, k] == F.PEC).any()
    # En la puerta (x = 5.1 m): cerrada en modo interior (las juntas se cierran), abierta en modo pasillo.
    ip, _, kp = dom.indice(4.6 + 1e-3, 0, 1.0)
    assert (dom.mat[ip, j0:j1, kp] == F.PEC).any()
    dom2 = F.construir_dominio(esc, f, dx, 'pasillo', (5, 7.5, 2.7))
    ip2, j02, kp2 = dom2.indice(4.6 + 1e-3, 6.0, 1.0)
    _, j12, _ = dom2.indice(4.6, 7.0, 1.5)
    assert not (dom2.mat[ip2, j02:j12, kp2] == F.PEC).any()
    assert any('cota superior' in n for n in dom2.notas)
