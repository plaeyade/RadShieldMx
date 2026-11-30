# IFC / STEP → GLB fuera de línea: camino oficial del búnker «Real»

**Decisión del 29-11-2026:** el cuarto real (IFC del arquitecto, STEP del fabricante, OBJ/PLY de un escaneo LiDAR) se
convierte a **GLB en la PC, fuera de línea**. Después se importa en Mapa RF 3D → Búnker → Real por la ruta glTF.

Así, la política de seguridad (CSP) del navegador **no se abre**: no se agrega `'unsafe-eval'`. La importación directa
de IFC y STEP en el navegador (web-ifc y occt-import-js, de #88) se queda como está, detrás de `VITE_WEB_IFC_URL` y
`VITE_OCCT_IMPORT_URL`, y bloqueada por la CSP. Registro en la cola: C-05 en [COLA-CALCULO.md](COLA-CALCULO.md).

## 1. Programas (todos gratuitos)

| Programa | Para qué | Licencia | Instalación |
|---|---|---|---|
| **IfcConvert** (IfcOpenShell) | IFC → GLB directo | LGPL-3.0 | Descargar el binario de Windows de ifcopenshell.org y descomprimirlo en `C:\IfcOpenShell` |
| **FreeCAD 1.0** | STEP (e IFC con el banco BIM) → OBJ teselado | LGPL-2.1 | `winget install --id FreeCAD.FreeCAD -e` |
| **Blender 4.x** | OBJ / STL / PLY / FBX / glTF (e IFC con Bonsai) → GLB con +Y arriba; escala y diezmado | GPL (sólo se usa como herramienta; nada de Blender entra al repositorio) | `winget install --id BlenderFoundation.Blender -e` |

## 2. Un paso: `herramientas\modelos_a_glb\convertir_a_glb.ps1`

Para PowerShell 5.1: sin comillas dobles dentro de los argumentos de los `.exe`, y `${var}` dentro de las cadenas.
FreeCAD y Blender reciben los datos por variables de entorno, así que nunca hay rutas entre comillas en la línea de
órdenes.

```powershell
Set-Location C:\GAMMA\RadShieldMx
# IFC del arquitecto (IfcConvert si está; si no, Blender con Bonsai)
powershell -ExecutionPolicy Bypass -File herramientas\modelos_a_glb\convertir_a_glb.ps1 -Entrada C:\RadShield\cuarto_i131.ifc
# STEP del fabricante en milímetros: FreeCAD -> OBJ -> Blender -> GLB en metros
powershell -ExecutionPolicy Bypass -File herramientas\modelos_a_glb\convertir_a_glb.ps1 -Entrada C:\RadShield\kiube.step -Escala 0.001
# Escaneo LiDAR pesado: diezmado al 30 %
powershell -ExecutionPolicy Bypass -File herramientas\modelos_a_glb\convertir_a_glb.ps1 -Entrada C:\RadShield\escaneo.obj -Diezmar 0.3
```

| Parámetro | Por omisión | Qué hace |
|---|---|---|
| `-Entrada` | — | `.ifc`, `.step`/`.stp`, `.obj`, `.stl`, `.ply`, `.fbx`, `.glb`/`.gltf` |
| `-Salida` | la misma ruta con `.glb` | archivo GLB |
| `-Metodo` | `auto` | `ifcconvert`, `freecad` (para STEP) o `blender` |
| `-Escala` | 1 | 0.001 si el modelo viene en mm |
| `-Diezmar` | 1 | fracción de triángulos que se conservan (Blender, modificador Decimate) |
| `-Deflexion` | 2 mm | finura del teselado de FreeCAD |
| `-IfcConvert`, `-FreeCAD`, `-Blender` | búsqueda en `PATH` y `Program Files` | ruta del `.exe` si no se encuentra |

## 3. A mano (si se prefiere)

```powershell
# IFC -> GLB
& C:\IfcOpenShell\IfcConvert.exe C:\RadShield\cuarto.ifc C:\RadShield\cuarto.glb
# STEP -> OBJ con FreeCAD (los datos van por variables de entorno)
$env:RS_ENTRADA = 'C:\RadShield\kiube.step'; $env:RS_SALIDA = 'C:\RadShield\kiube.obj'; $env:RS_DEFLEXION = '2'
& 'C:\Program Files\FreeCAD 1.0\bin\FreeCADCmd.exe' herramientas\modelos_a_glb\a_obj_freecad.py
# OBJ -> GLB con Blender
$env:RS_ENTRADA = 'C:\RadShield\kiube.obj'; $env:RS_SALIDA = 'C:\RadShield\kiube.glb'; $env:RS_ESCALA = '0.001'; $env:RS_DIEZMAR = '1'
& 'C:\Program Files\Blender Foundation\Blender 4.2\blender.exe' --background --factory-startup --python herramientas\modelos_a_glb\a_glb_blender.py
```

También en la interfaz gráfica:

- **FreeCAD:** Archivo → Exportar → glTF (FreeCAD 1.0).
- **Blender:** Archivo → Exportar → glTF 2.0 (.glb), con «+Y arriba» marcado.
- **CAD Assistant** de Open Cascade, gratuito, para revisar el STEP.

## 4. Comprobaciones antes de importar

1. **Unidades y ejes.** El GLB debe estar en metros y con +Y arriba. Si el cuarto aparece de lado o 1 000 veces más
   grande, corregir con `-Escala` o, en Blender, con «Apply → Rotation & Scale». El panel «Real» también tiene escala,
   giro y desplazamiento (`AjusteModelo`).
2. **Tamaño.** Un cuarto debe pesar menos de unos 20 MB. Un escaneo se diezma al 20–40 %.
3. **Privacidad.** El GLB de un sitio real no se versiona en git ni se sube a la nube: se queda en la PC. En el escaneo no
   debe haber pacientes, documentos ni pantallas legibles (docs/METODOLOGIA-LIDAR.md, en #90).
4. **Licencia.** Los modelos de fabricante con licencia («no subir a repos públicos») sólo van en 3D-Models (privado) o
   en la PC.

## 5. Pruebas

`herramientas/mediciones/pruebas/test_reglas_powershell.py` revisa todos los `.ps1` del repositorio. Comprueba que no
haya comillas dobles en las llamadas a `.exe` ni `$var:` dentro de una cadena. Los scripts de FreeCAD y Blender sólo
corren dentro de esos programas, así que no tienen prueba automática aquí. Se prueban en la PC con el IFC y el STEP de
prueba de #88.
