# Metodología de escaneo LiDAR del cuarto de I-131 y del búnker

Fecha: 29-11-2026. Rol: ESR. Es una metodología técnica, no clínica: ATA 2025 no aplica. Nivel de evidencia de cada
recomendación: **opinión de expertos / práctica de la industria del escaneo**, salvo donde se cita otra cosa.

Para qué sirve el escaneo en RadShield-MX: **ver** el cuarto real (muebles, plafón, puertas, ductos) en el modo «Real» del
Mapa RF 3D, comprobar dónde están de verdad la cama y los equipos, y alinear el plano. **No** da espesores ni
materiales: el blindaje, la dosis y la RF siguen saliendo del plano y de sus capas.

---

## 1. Equipos

| Equipo | Tipo | Precisión típica en un cuarto | Costo aproximado | Cuándo |
|---|---|---|---|---|
| **iPhone Pro / iPad Pro con LiDAR** (12 Pro o posterior; iPad Pro 2020 o posterior) | LiDAR de corto alcance (≈ 5 m) + cámara | ±1–3 cm en distancias de 1–5 m; la deriva crece con el recorrido (≈ 1 % del largo) | el equipo (muchos ya lo tienen) | **Opción por omisión**: cuartos de hospitalización, baño, pasillo |
| **Escáner de mano de estructura ligera** (p. ej. Revopoint, Creality, EinScan) | luz estructurada | sub-milimétrica, pero sólo objetos de < 2 m | 500–5 000 USD | Piezas: marco de puerta, umbral, pasacables. No para el cuarto entero |
| **Matterport Pro3** | LiDAR fijo en trípode (100 m) | ±20 mm a 10 m (dato del fabricante) | ≈ 6 000 USD + suscripción | Áreas grandes, varios cuartos y el búnker completo; recorrido virtual |
| **Leica BLK360 G2** / **BLK2GO** | escáner láser terrestre / SLAM de mano | mm a pocos mm | decenas de miles de USD (o renta por día) | Levantamiento arquitectónico formal del búnker (BIM), cuando haga falta precisión de obra |
| **Servicio externo de levantamiento** (escáner terrestre + modelado BIM) | — | mm; entrega IFC/RVT | por cotización | Si el arquitecto o la CNSNS piden planos as-built |

Recomendación: **iPhone/iPad Pro con LiDAR** para el cuarto de I-131 y el baño; **Matterport Pro3 o un BLK360 rentado**
(o un despachador externo) para el búnker si se quiere el modelo completo con precisión de obra.

## 2. Apps (iOS) y formatos

Precios del 29-11-2026: **Polycam verificado en su página**; los demás son aproximados y hay que confirmarlos al comprar.

| App | Costo | Exporta | Notas |
|---|---|---|---|
| **Polycam** | Gratis (glTF); Basic 150 USD/año o 30 USD/mes; Business 300 USD/usuario/año | glTF/GLB (gratis); OBJ, USDZ, LAS, DXF (Basic+) | Modo LiDAR, «Room» (RoomPlan) y fotogrametría. El más completo |
| **Scaniverse** (Niantic) | gratis | GLB, OBJ, USDZ, PLY, LAS | Procesa en el teléfono (no sube a la nube): **mejor para privacidad** |
| **3d Scanner App** (Laan Labs) | gratis (con compras opcionales) | GLB, OBJ, USDZ, PLY, LAS, E57, DAE, STL | Muchos formatos; procesa en el teléfono |
| **SiteScape** | gratis; plan de pago para exportar sin límite | E57, PLY, RCS (nube de puntos) | Para nube de puntos y CAD; no da malla texturizada |
| **Canvas** (Occipital) | escaneo gratis; conversión a CAD de pago por escaneo | USDZ/OBJ; CAD (DWG, RVT, SKP) e IFC por pago | Para planos as-built del cuarto |
| **RoomPlan** de Apple (dentro de Polycam «Room», Canvas, 3d Scanner App y otras) | gratis (API de iOS 16+) | USDZ paramétrico (muros, puertas, ventanas, muebles como cajas) | Rápido y limpio; da muros y huecos, no la geometría fina |
| **Matterport** (app + Pro3 o iPhone) | suscripción | MatterPak (OBJ + nube E57), E57; BIM (IFC/RVT) de pago | Recorrido virtual y medición; el iPhone sirve como captura básica |

Formatos que importa RadShield-MX hoy: **glTF/GLB directo**; IFC y STEP con `VITE_WEB_IFC_URL` / `VITE_OCCT_IMPORT_URL`
(bloqueados por la CSP; ver `docs/BUNKER-REAL-3D.md`). USDZ, OBJ, PLY y E57 se convierten a GLB en Blender o
CloudCompare (§5).

## 3. Protocolo paso a paso (≈ 45 min por cuarto)

### 3.1 Preparación (10 min)

1. **Cuarto vacío de personas.** Sin paciente, sin personal en el campo de visión. Nunca escanear un cuarto ocupado.
2. **Sin documentos ni pantallas con datos:** retirar expedientes, etiquetas con nombre, pizarrones; apagar monitores o
   dejar la pantalla en negro. Tapar placas con nombres de personas.
3. **Protección radiológica:** cuarto liberado por el ESR (sin paciente con I-131 y monitoreo de contaminación
   superficial en límites). Si no está liberado, no se escanea.
4. **Puertas** en la posición que se quiere registrar (cerrada para la geometría del muro; luego una pasada abierta si
   interesa el marco y el traslape).
5. **Puntos de control para la escala:** pegar 4 marcas (cinta de color o dianas impresas de 10 cm, en papel mate)
   en dos muros opuestos y en el piso, a 1.0 m del piso. Medir con **cinta métrica o distanciómetro láser** al menos
   **3 distancias largas** entre marcas (p. ej. 3–4 m) y la **altura del plafón**. Anotar en la hoja de campo.
6. Teléfono cargado, **lente limpio**, modo avión salvo que la app lo necesite; desactivar la subida automática a la nube
   si se usa una app que procesa en el teléfono.

### 3.2 Iluminación

- Todas las luces encendidas, **uniformes**; evitar contraluces de ventanas (cerrar persianas).
- Sin luz parpadeante (algunas LED a 50/60 Hz): si la imagen parpadea en video, cambiar de luminaria.
- El LiDAR mide en la oscuridad, pero la **textura** (y la alineación visual) necesita luz.

### 3.3 Recorrido

1. Empezar en una esquina, con el teléfono a la altura del pecho, **apuntando al muro a 1–1.5 m**.
2. Caminar **despacio** (≈ 0.3 m/s) por el perímetro, en sentido horario, con la cámara perpendicular al muro.
3. Segunda vuelta **a otra altura**: hacia el plafón (rejillas, lámparas, ductos, cámara, AP) y luego hacia el piso
   (umbral, zoclo, bajo la cama).
4. Rodear los muebles y equipos fijos (cama, buró, mampara, monitor de área) a 0.5–1 m.
5. **Cerrar el lazo**: terminar donde empezó y volver a ver la primera esquina (reduce la deriva).
6. El baño y el pasillo, en **escaneos separados** que luego se alinean (los espacios chicos con puerta generan deriva).
7. Repetir si la app avisa «move slower» o si quedan huecos (zonas negras en la vista previa).

### 3.4 Superficies difíciles

| Superficie | Problema | Qué hacer |
|---|---|---|
| **Plomo** (láminas expuestas, mampara) | gris oscuro y mate: absorbe el láser → huecos | Más luz y más cerca (0.5–1 m); cinta de pintor mate en franjas si hace falta |
| **Espejos** | el láser ve un «cuarto fantasma» detrás | Tapar con papel o tela durante el escaneo |
| **Vidrio** (ventanas, vidrio plomado de la mampara o de la mirilla) | transparente: se ve lo de atrás, el vidrio no | Cinta mate en el borde y en una cruz; o modelarlo después como plano |
| **Acero inoxidable pulido** (sanitario de acero, tarja, barandales) | reflejos especulares → ruido | Spray de escaneo (talco o revelador de grietas que se evapora) **sólo si el ESR lo autoriza** en zona controlada; o aceptar el ruido y modelar la pieza |
| **Superficies blancas lisas** (muros) | sin textura: la alineación visual falla | Las marcas de control ayudan; LiDAR las mide bien |
| **Pantallas encendidas** | reflejos y datos visibles | Apagarlas |

### 3.5 Precisión esperada

- iPhone/iPad Pro: **±1–3 cm** en un cuarto de 4 × 4.5 m si se cierra el lazo; **errores de escala de 1–2 %** en
  recorridos largos o con pocas texturas. Se corrigen con los puntos de control (§5.3).
- Aceptación propuesta: diferencia **≤ 2 cm o ≤ 1 %** entre las distancias medidas con cinta y las del modelo
  escalado. Si no se cumple, repetir el escaneo.
- Matterport Pro3 y BLK: mm a 2 cm; suficientes para un as-built.

## 4. Privacidad

- **No escanear pacientes ni personal**, ni documentos, expedientes, pizarrones, monitores con datos, credenciales o
  placas con nombres. Si aparecen, **repetir** el escaneo; no basta con borrar la textura.
- Preferir apps que **procesan en el teléfono** (Scaniverse, 3d Scanner App) o desactivar la nube del proveedor.
- El archivo del escaneo **no se versiona** en git ni se sube a ningún repositorio (el repositorio es público): se
  importa en la app desde la PC local y se queda ahí. RadShield-MX sólo lo dibuja; no lo envía a ningún lado.
- Datos de pacientes, nunca. Si se escanea un cuarto ocupado por error, borrar el archivo del teléfono y de la nube
  del proveedor.

## 5. Postproceso

Herramientas libres: **Blender** (GPL, gratuito), **MeshLab** (GPL), **CloudCompare** (GPL). Usarlas como programas
no afecta la licencia del modelo resultante.

### 5.1 Limpieza (Blender o MeshLab)

1. Importar (glTF/GLB, OBJ, USDZ en Blender ≥ 3.6; PLY/E57 en CloudCompare).
2. Borrar lo que está fuera del cuarto (pasillo visto por la puerta, reflejos de espejos, «fantasmas»).
3. Rellenar huecos pequeños (MeshLab: *Close Holes*); los grandes se dejan.
4. Revisar la textura: si se ve un documento, una pantalla o una persona, **descartar y volver a escanear**.

### 5.2 Reducción de polígonos

- Blender: modificador **Decimate** (Collapse) a **< 200 000 triángulos** por cuarto; MeshLab: *Quadric Edge Collapse*.
- Textura a 2048 × 2048 (o 4096 si se ve borrosa) en JPEG.

### 5.3 Orientación y escala

1. Medir en el modelo las **mismas distancias** entre marcas que se tomaron con la cinta.
2. Factor de escala = distancia de la cinta / distancia del modelo (promedio de las 3). Aplicarlo (*Apply Scale*).
3. Piso en **y = 0** (glTF +Y arriba); girar para que los muros queden paralelos a los ejes del plano.
4. Origen en la **esquina (0, 0) del plano** de RadShield, con +X al este y +Z al sur (glTF), en **metros**.

### 5.4 Nube de puntos (E57, LAS, PLY) → malla

CloudCompare: submuestrear a 5 mm → normales → **Poisson** (profundidad 10–11) → recortar por densidad →
exportar PLY → Blender → GLB.

### 5.5 IFC (RoomPlan, Canvas, Matterport BIM) → GLB

`IfcConvert cuarto.ifc cuarto.glb` (IfcOpenShell, LGPL) o Blender + Bonsai. Es la ruta recomendada mientras la CSP
bloquee web-ifc.

### 5.6 Exportar

Blender → *File → Export → glTF 2.0*: formato **GLB**, **+Y Up**, *Apply Modifiers*, materiales y texturas incluidos,
compresión Draco **apagada** (el cargador de la app no trae el decodificador Draco).

## 6. Importar en RadShield-MX

1. Abrir **Verificación → Mapa RF 3D** (banderas `VITE_MAPA_RF_3D` y `VITE_ELECTRONICA_TID_3D`).
2. **Búnker → Real (geometría + modelos 3D)** → *Elegir archivo* → el `.glb`.
3. Ajustar **escala** (1 si ya se escaló), **giro**, **dx, dy, dz** hasta que la traza de los muros del plano
   coincida con el escaneo.
4. Los **modelos genéricos** (cama, mobiliario, equipos, baño, gammacámara) se pueden apagar para ver sólo el escaneo
   (casilla «Modelos genéricos»).
5. Si la posición real de la cama o de los equipos difiere del plano, corregirla en el panel de la electrónica (x, y
   del paciente) y en el plano.

Las pruebas `src/__tests__/lib/importarBunkerReal.test.ts` cubren la importación; el escaneo en sí no entra en el
repositorio.

## 7. Hoja de campo (mínimo)

`sitio, cuarto, fecha, equipo, app y versión, operador (R-### o iniciales), estado del cuarto (liberado por el ESR: sí/no),
puntos de control (id, distancia de cinta en m), altura del plafón, observaciones (superficies difíciles, repeticiones)`.
Sin nombres de pacientes ni de personal.
