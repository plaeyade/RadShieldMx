"""FreeCADCmd: abre STEP (o IFC con el banco BIM) y lo tesela a OBJ para que Blender lo pase a GLB.

Lo llama convertir_a_glb.ps1. FreeCADCmd abre como documento cualquier argumento extra, por eso la entrada, la salida y la
deflexión llegan por variables de entorno (RS_ENTRADA, RS_SALIDA, RS_DEFLEXION en mm).
"""
import os

import FreeCAD  # noqa: E402  (sólo existe dentro de FreeCAD)
import Import  # noqa: E402
import Mesh  # noqa: E402
import MeshPart  # noqa: E402

entrada = os.environ['RS_ENTRADA']
salida = os.environ['RS_SALIDA']
deflexion = float(os.environ.get('RS_DEFLEXION', '2') or 2)

doc = FreeCAD.newDocument('rs')
if entrada.lower().endswith('.ifc'):
    import importIFC  # banco BIM (usa ifcopenshell)
    importIFC.insert(entrada, doc.Name)
else:
    Import.insert(entrada, doc.Name)
doc.recompute()
malla = Mesh.Mesh()
n = 0
for o in doc.Objects:
    forma = getattr(o, 'Shape', None)
    if forma is None or forma.isNull() or not forma.Faces:
        continue
    malla.addMesh(MeshPart.meshFromShape(Shape=forma, LinearDeflection=deflexion, AngularDeflection=0.5, Relative=False))
    n += 1
malla.write(salida)
print(f'OBJ: {salida} ({n} sólidos, {malla.CountFacets} triángulos)')
