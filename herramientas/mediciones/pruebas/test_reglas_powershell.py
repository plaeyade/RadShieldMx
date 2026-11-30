"""Reglas de PowerShell 5.1 en todos los .ps1 del repositorio: sin comillas dobles dentro de los argumentos de un .exe
(se rompen al pasar a procesos nativos) y nunca «$var:» dentro de una cadena con comillas dobles (usar ${var}:)."""
import os
import re

RAIZ = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))


def _ps1():
    for base, dirs, archivos in os.walk(os.path.join(RAIZ, 'herramientas')):
        for a in archivos:
            if a.endswith('.ps1'):
                yield os.path.join(base, a)


def _sin_comentarios(linea):
    return '' if linea.lstrip().startswith('#') else linea


def test_hay_scripts():
    assert len(list(_ps1())) >= 3


def test_sin_var_dos_puntos_en_cadenas():
    malas = []
    for ruta in _ps1():
        for n, linea in enumerate(open(ruta, encoding='utf-8'), 1):
            for cad in re.findall(r'"([^"]*)"', _sin_comentarios(linea)):
                if re.search(r'\$(?!\{)(?!env:)[A-Za-z_]\w*:', cad):
                    malas.append(f'{os.path.basename(ruta)}:{n}: {cad}')
    assert not malas, malas


def test_sin_comillas_dobles_en_argumentos_de_exe():
    malas = []
    for ruta in _ps1():
        for n, linea in enumerate(open(ruta, encoding='utf-8'), 1):
            t = _sin_comentarios(linea).strip()
            # Llamada a un ejecutable: «& algo ...» o un .exe conocido al inicio de la línea.
            if re.match(r'^(&\s|(py|python|winget|nvidia-smi|IfcConvert|blender|FreeCADCmd)(\.exe)?\s)', t) and '"' in t:
                malas.append(f'{os.path.basename(ruta)}:{n}: {t}')
    assert not malas, malas
