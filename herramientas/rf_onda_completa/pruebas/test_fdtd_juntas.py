"""Pruebas del FDTD 2D de juntas (pytest). Validan contra resultados analíticos conocidos; ~2 min en una CPU."""
import json
import math
import os
import sys

import numpy as np
import pytest

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(AQUI))
from fdtd_juntas import C0, CASOS_TABLA, Geometria, construir_malla, sigma_w, suavizar

TABLA = os.path.join(AQUI, '..', '..', '..', 'src', 'data', 'rf', 'fugaJuntasFDTD.json')
F = np.arange(0.4e9, 7.0e9 + 1, 0.01e9)


def test_malla_rendija_tiene_el_gap_y_la_profundidad_pedidos():
    m = construir_malla(Geometria('rendija', gap_mm=4, prof_mm=10))
    col = m.metal[m.npml + int(round(12e-3 / m.dx)) + 2]  # una columna dentro del conductor
    assert (~col).sum() == round(4e-3 / m.dx)
    filas = m.metal[:, 0]
    assert filas.sum() == round(10e-3 / m.dx)


def test_traslape_no_tiene_linea_de_vista():
    m = construir_malla(Geometria('traslape', gap_mm=3, traslape_mm=25))
    # ninguna fila en y atraviesa la pantalla sin tocar metal
    zona = m.metal[m.npml:-m.npml]
    assert zona.any(axis=0).all()


def test_tm_bajo_corte_decae_como_la_guia_de_placas_paralelas():
    """E paralelo a la rendija: |T|² ∝ exp(−2αD), α = √((π/w)² − k²). w = 5 mm, D = 4 → 10 mm a 2.44 GHz."""
    f = np.array([2.44e9])
    a = sigma_w(Geometria('rendija', gap_mm=5, prof_mm=4), f)['tm'][0]
    b = sigma_w(Geometria('rendija', gap_mm=5, prof_mm=10), f)['tm'][0]
    k = 2 * math.pi * 2.44e9 / C0
    alfa = math.sqrt((math.pi / 5e-3) ** 2 - k ** 2)
    esperado = -8.686 * alfa * 6e-3
    assert 10 * math.log10(b / a) == pytest.approx(esperado, abs=3.0)


def test_tem_resuena_con_el_maximo_fisico_lambda_sobre_pi():
    """E perpendicular: rendija de 2 mm × 50 mm resuena cerca de c/2D (menos la corrección de extremos) con σ ≈ λ/π
    (Takakura 2001) y nunca supera el límite monomodo 2D λ/π (con 15 % de tolerancia numérica)."""
    r = sigma_w(Geometria('rendija', gap_mm=2, prof_mm=50), F)
    te = r['te']
    cota = C0 / F / math.pi
    assert np.all(te <= 1.15 * cota)
    sel = (F > 1.5e9) & (F < 4.0e9)
    k = np.argmax(te[sel] / cota[sel])
    f_pico = F[sel][k]
    assert 2.3e9 <= f_pico <= 3.1e9
    assert te[sel][k] / cota[sel][k] > 0.4


@pytest.mark.skipif(not os.path.exists(TABLA), reason='tabla no generada')
def test_tabla_del_front_completa_y_coherente():
    t = json.load(open(TABLA, encoding='utf-8'))
    assert len(t['casos']) == len(CASOS_TABLA)
    assert len(t['f_GHz']) == len(t['casos'][0]['sigma_te_m'])
    # a mayor gap, más fuga (promedio en banda) en la lámina delgada
    prom = {c['gap_mm']: np.mean(c['sigma_te_m']) for c in t['casos'] if c['tipo'] == 'rendija' and c['prof_mm'] == 2}
    gaps = sorted(prom)
    assert all(prom[a] < prom[b] for a, b in zip(gaps, gaps[1:]))
    # TM (bajo corte) siempre por debajo de TE
    for c in t['casos']:
        assert np.mean(c['sigma_tm_m']) < np.mean(c['sigma_te_m'])


def test_suavizado_conserva_un_valor_constante():
    v = np.full_like(F, 3.0)
    assert np.allclose(suavizar(F, v), 3.0)


@pytest.mark.skipif(os.environ.get('RF_PRUEBAS_LENTAS') != '1', reason='lenta (~2 min): RF_PRUEBAS_LENTAS=1')
def test_fdtd3d_ducto_bajo_corte():
    """Ducto de 40 × 40 mm: de 20 a 60 mm de largo, a 2.44 GHz baja −8.686·α·40 mm (TE10, α = √((π/a)² − k²))."""
    from fdtd3d_abertura import area_transmision
    f = np.array([2.44e9])
    a = area_transmision(40, 40, 20, f)['A_m2'][0]
    b = area_transmision(40, 40, 60, f)['A_m2'][0]
    k = 2 * math.pi * 2.44e9 / C0
    alfa = math.sqrt((math.pi / 0.04) ** 2 - k ** 2)
    assert 10 * math.log10(b / a) == pytest.approx(-8.686 * alfa * 0.04, abs=2.0)
