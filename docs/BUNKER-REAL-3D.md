# Búnker «Esquemático / Real» en la escena 3D

Parte de `VITE_ELECTRONICA_TID_3D` (apagada por omisión), dentro del Mapa RF 3D. El selector está en la cabecera
de la vista 3D:

- **Esquemático (cajas):** los muros del plano extruidos con su espesor y su color por material, más primitivas
  etiquetadas para la cama, el paciente y los equipos. Es lo de siempre: simple y rápido.
- **Real (geometría + modelos 3D):** se agregan a la escena dos cosas:
  1. **Modelos GLB a escala real de los equipos** del plano. Usa la misma ruta (`VITE_EQUIPO_GLB_BASE`), la misma
     correspondencia equipo → modelo (`modelosEquipoGlb.ts`) y el mismo cargador glTF (`babylonModulos.ts`) que la
     vista 3D del búnker en Inspección 3D.
  2. **La geometría del cuarto importada** de un archivo. Con un cuarto importado, los muros esquemáticos se reducen
     a su traza en el piso. El cálculo RF y el de dosis siguen usando los muros del plano.

  Hay ajuste de escala, giro y traslado (x, y, z) para alinear el modelo con el plano.

Lo que se importa sólo se dibuja; no se sube a ningún lado y no entra en el repositorio.

**Coordenadas.** El modelo debe estar en metros, con el origen en la esquina (0, 0) del plano (x al este, y al sur del
plano). En glTF eso es +X este, +Y arriba y +Z sur; IFC y STEP usan sus ejes normales (norte = +Y del CAD). La escena
corrige la lateralidad de cada formato.

## 1. Formatos y cómo obtener cada uno

| Formato | Cómo se lee | Configuración | Origen típico |
|---|---|---|---|
| **glTF 2.0 / GLB** | Directo, con el cargador glTF de Babylon | ninguna | Exportación de Blender, Revit (complemento glTF), SketchUp, escaneos |
| **IFC** (BIM, ISO 16739) | `web-ifc` (MPL-2.0) en WASM, cargado al importar | `VITE_WEB_IFC_URL` = ruta a `web-ifc-api.js`, con `web-ifc.wasm` en la misma carpeta | Modelo BIM del arquitecto (Revit, ArchiCAD, Allplan, Tekla) |
| **STEP** (ISO 10303 AP203/214/242) | `occt-import-js` (LGPL-2.1, OpenCascade en WASM), cargado al importar | `VITE_OCCT_IMPORT_URL` = ruta a `occt-import-js.js`, con `occt-import-js.wasm` al lado | CAD de herrería, blindajes o equipo del fabricante (SolidWorks, Inventor, FreeCAD, Fusion) |
| **Escaneo LiDAR / fotogrametría** | Como glTF/GLB | ninguna | Polycam, Scaniverse, Matterport (ver §2) |

Si la variable de IFC o de STEP está vacía, el formato se rechaza con un mensaje que dice qué configurar. La
alternativa es exportar ese archivo a GLB.

**Política de seguridad (CSP).** `web-ifc` y `occt-import-js` usan embind de Emscripten, que crea funciones con
`new Function`. La CSP de `index.html` no permite `'unsafe-eval'` y el navegador las bloquea; la app lo detecta y lo
avisa. El código está probado con la CSP desactivada: un IFC de prueba da 1 malla y el STEP de prueba, 18. Hay dos
salidas:

1. **Camino OFICIAL (decisión del 29-11-2026):** convertir el IFC o el STEP a GLB fuera de línea y usar la ruta glTF,
   que funciona con la CSP actual. Script de un paso para PowerShell 5.1:
   `herramientas\modelos_a_glb\convertir_a_glb.ps1` (IfcConvert, FreeCAD y Blender); ver [IFC-A-GLB.md](IFC-A-GLB.md).
   - IFC: `IfcConvert cuarto.ifc cuarto.glb`, de IfcOpenShell (LGPL), o Blender + Bonsai.
   - STEP: FreeCAD (Archivo → Exportar → glTF), o CAD Assistant de Open Cascade (gratuito).
2. Agregar `'unsafe-eval'` a `script-src`. **Requiere autorización del propietario**, porque debilita la CSP de toda
   la app.

Además, las rutas deben ser del **mismo origen** que la app (CSP `script-src 'self'`).

Ninguna biblioteca WASM entra en el bundle ni en `package.json`. Para usarlas en local:

```
npm i --no-save web-ifc occt-import-js
cp node_modules/web-ifc/web-ifc-api.js node_modules/web-ifc/web-ifc.wasm      public-local/wasm/
cp node_modules/occt-import-js/dist/occt-import-js.{js,wasm}                   public-local/wasm/
VITE_WEB_IFC_URL=/wasm/web-ifc-api.js VITE_OCCT_IMPORT_URL=/wasm/occt-import-js.js npm run dev
```

Hay que servir `public-local/` como estático, o bien poner una URL interna.

Notas sobre los formatos:

- **IFC.** web-ifc entrega los vértices en +Y arriba y en metros. Se aplica la matriz de cada geometría colocada y
  se conserva el color de su estilo. `COORDINATE_TO_ORIGIN` lleva el modelo al origen; luego se ajusta con los campos
  de traslado.
- **STEP.** El B-rep se tesela con `BRepMesh` (deflexión 0.2 % de la caja envolvente) y se pide en metros
  (`linearUnit: 'meter'`). El CAD suele ser +Z arriba: se convierte a +Y. Se validó con el STEP de prueba de la
  biblioteca (`as1-oc-214.stp`, 18 mallas, caja de 0.20 × 0.15 × 0.08 m).
- **OBJ, USDZ, E57 o nubes de puntos.** No se importan directamente: se convierten a GLB en Blender. En USDZ, Blender
  ≥ 3.6 trae el importador. Una nube E57 primero se malla (CloudCompare: Poisson) y se decima.

## 2. Escaneo del cuarto (LiDAR / fotogrametría)

La metodología completa (equipos, apps, protocolo, superficies difíciles, postproceso y privacidad) está en
[METODOLOGIA-LIDAR.md](METODOLOGIA-LIDAR.md). Resumen:

1. **Captura.** Polycam o Scaniverse en un iPhone/iPad Pro con LiDAR, en modo LiDAR o «Space». Hay que recorrer el
   cuarto a 1–1.5 m de los muros y a dos alturas. Con fotogrametría (sin LiDAR) la escala no es fiable: hay que medir
   una distancia de referencia.
2. **Exportación.**
   - Polycam: Export → GLTF/GLB, «meters».
   - Scaniverse: Share → GLB.
   - Matterport: MatterPak (OBJ + nube E57) → Blender → GLB.
3. **Limpieza** (Blender): recortar el exterior, decimar a menos de 200 000 triángulos (modificador *Decimate*),
   aplicar escala y rotación, y exportar a glTF 2.0 con «+Y Up».
4. **Alineación.** Importar en el diálogo (modo Real) y ajustar el giro y el traslado hasta que la traza de los
   muros del plano coincida con el escaneo.

El escaneo sirve para **ver** el cuarto real (mobiliario, plafón, puertas) y para comprobar las posiciones de
los equipos. No da espesores ni materiales: el blindaje y la RF siguen saliendo del plano.

**Privacidad.** Un escaneo puede capturar pacientes, expedientes o pantallas. Hay que escanear con el cuarto vacío,
revisar las texturas y no subir el archivo a la nube del proveedor si hay datos visibles. El archivo no se versiona.

## 3. Modelos GLB de los equipos (licencia)

Los GLB a escala real están en el repositorio **privado** `plaeyade/3D-Models`
(`modelos/<equipo>/glb/<clave>_web.glb`):

- Elekta Versa HD
- Elekta Leksell Gamma Knife
- Siemens Biograph Trinion (PET/CT)
- Elekta Studio (braquiterapia)

Sus fichas dicen: «Modelos licenciados al propietario. NO subir a repositorios públicos ni a internet». Por eso
este repositorio público no los copia: la app los pide a `VITE_EQUIPO_GLB_BASE`, que está vacía por omisión y vacía
en staging. Ver [MODELOS_EQUIPO_GLB.md](MODELOS_EQUIPO_GLB.md).

## 4. Modelos que faltan (hoy son primitivas etiquetadas)

> **Actualización 29-11-2026:** todos los elementos de esta tabla ya tienen un **modelo genérico procedural** propio
> (sin licencia de terceros) en el modo «Real», más sanitario, lavabo, mesa, silla y mampara plomada. Ver
> [MODELOS-3D-LIBRES.md](MODELOS-3D-LIBRES.md) y el manifiesto `src/data/modelos3d/manifiesto.json`. La tabla se conserva
> como registro de la decisión.

No hay modelo 3D con licencia compatible con un repositorio público para ninguno de estos:

| Elemento | Estado | Cómo conseguirlo |
|---|---|---|
| Gammacámara SPECT (o SPECT/CT) | falta | Modelarlo de dimensiones públicas (guía de sitio del fabricante) y fotos propias; o un modelo CC-BY/CC0 genérico |
| Cama hospitalaria | primitiva | CC0 / CC-BY genérico (p. ej. Poly Haven, Sketchfab con licencia CC-BY verificada) o modelado propio |
| Mobiliario (buró, sillón, mesa puente, mampara plomada) | primitiva / no está | modelado propio en Blender a partir de medidas |
| Monitor de signos vitales, bomba de infusión, oxímetro, pulsera | primitivas | modelado propio genérico, **sin marca ni logotipo** ([PROPIEDAD_INTELECTUAL](https://github.com/plaeyade/3D-Models/blob/main/docs/PROPIEDAD_INTELECTUAL.md) de 3D-Models) |
| Cámara, TV, router/AP, gateway BLE | primitivas | ídem |
| Detectores (monitor de área, contaminómetro, sonda) | no están | modelado propio |
| Camilla del PET/CT y de la gammacámara | dentro del GLB del Trinion; no para SPECT | — |

Dónde pondría cada modelo nuevo:

- Si es propio, o tiene una licencia que permita redistribuirlo (CC0 o CC-BY con atribución), puede ir en
  `public/modelos/` de este repositorio.
- Si es de un tercero o del fabricante, va en `3D-Models` (privado) y se sirve con `VITE_EQUIPO_GLB_BASE`.

## 5. Pruebas

- `src/__tests__/lib/importarBunkerReal.test.ts`: detección de formato; matriz y color de IFC; +Z → +Y y metros en
  STEP; mensaje cuando falta la URL de la biblioteca.
- `src/__tests__/dialogs/MapaRF3DElectronicaTID.test.tsx`: el selector y el estado del modo Real.
