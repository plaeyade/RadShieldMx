"""Blender (modo --background): importa OBJ / STL / PLY / FBX / glTF / IFC (con Bonsai) y exporta GLB con +Y arriba.

Lo llama convertir_a_glb.ps1. Los parámetros llegan por variables de entorno (RS_ENTRADA, RS_SALIDA, RS_ESCALA,
RS_DIEZMAR) para no depender de comillas en la línea de órdenes de PowerShell 5.1.
"""
import os
import sys

import bpy  # noqa: E402  (sólo existe dentro de Blender)

entrada = os.environ['RS_ENTRADA']
salida = os.environ['RS_SALIDA']
escala = float(os.environ.get('RS_ESCALA', '1') or 1)
diezmar = float(os.environ.get('RS_DIEZMAR', '1') or 1)
ext = os.path.splitext(entrada)[1].lower()

bpy.ops.wm.read_factory_settings(use_empty=True)
if ext == '.obj':
    bpy.ops.wm.obj_import(filepath=entrada)
elif ext == '.stl':
    bpy.ops.wm.stl_import(filepath=entrada)
elif ext == '.ply':
    bpy.ops.wm.ply_import(filepath=entrada)
elif ext == '.fbx':
    bpy.ops.import_scene.fbx(filepath=entrada)
elif ext in ('.glb', '.gltf'):
    bpy.ops.import_scene.gltf(filepath=entrada)
elif ext == '.ifc':
    if not hasattr(bpy.ops, 'bim'):
        sys.exit('IFC en Blender requiere el complemento Bonsai (antes BlenderBIM); o usa IfcConvert (-Metodo ifcconvert).')
    bpy.ops.bim.load_project(filepath=entrada)
else:
    sys.exit(f'Extensión no soportada por Blender: {ext} (STEP: usa -Metodo freecad)')

mallas = [o for o in bpy.context.scene.objects if o.type == 'MESH']
for o in mallas:
    if escala != 1.0:
        o.scale = (o.scale[0] * escala, o.scale[1] * escala, o.scale[2] * escala)
    if diezmar < 1.0:
        m = o.modifiers.new('diezmar', 'DECIMATE')
        m.ratio = diezmar
bpy.ops.export_scene.gltf(filepath=salida, export_format='GLB', export_yup=True, export_apply=True)
print(f'GLB: {salida} ({len(mallas)} mallas)')
