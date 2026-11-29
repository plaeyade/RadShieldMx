# Banderas de funciones de RadShield-MX

Inventario de todas las banderas de funciones del frontend al 23-11-2026 (PR #79, vista 3D Babylon activa por omisión).
Responde a «¿cuáles siguen apagadas?».

Staging (desde el 27-11-2026): `.env.staging` + `npm run build:staging`, sólo Babylon encendida; calendario por etapas
y checklist en [STAGING.md](STAGING.md).

Hay dos clases:

- **Banderas de compilación** (`import.meta.env.VITE_*`): se fijan al construir (`VITE_X=true npm run build`); no se
  pueden cambiar desde el navegador. Son las que gobiernan los visores y la física.
- **Banderas en tiempo de ejecución** (`featureFlags` de `src/lib/featureFlags.ts`): valor por omisión en el código,
  sobrescribible con `localStorage['radshield_feature_flags']`. Ninguna toca el cálculo de dosis.

Regla general: una bandera booleana de compilación sólo se enciende con el texto exacto `'true'`. La única excepción es
`VITE_VISOR_3D_BABYLON`, que está encendida salvo `'false'` o `'0'`.

## 1. Banderas de compilación: visores y motor de dosis (`src/lib/featureFlags.ts`)

| Bandera (constante / variable) | Por omisión | Para qué sirve |
|---|---|---|
| `VISOR_3D_BABYLON` / `VITE_VISOR_3D_BABYLON` | **ENCENDIDA** (desde el 23-11-2026, autorización del propietario) | Vista 3D Babylon de Inspección 3D (F455–F474 + GLB del equipo, Fase 13). Visual: no calcula dosis. Se apaga con `=false`/`=0` (Babylon queda como rama muerta y no se emite `vendor-babylon`). También la lee `vite.config.ts`. |
| `VISORES_EN_REVISION` / `VITE_VISORES_EN_REVISION` | apagada | Reactiva a la vez los 4 visores en revisión (Curvas Isodosis, 3D Dose Mapping, Heat Map Avanzado, Isosuperficie 3D) en menús, barra lateral y paleta de comandos. |
| `VISOR_HEATMAP_AVANZADO` / `VITE_VISOR_HEATMAP_AVANZADO` | apagada | Sólo el visor Heat Map Avanzado (`HeatMapViewer`, id `heatmap`). |
| `VISOR_ISODOSIS` / `VITE_VISOR_ISODOSIS` | apagada | Sólo Curvas Isodosis (`IsodosisViewer`, id `isodosis`). |
| `VISOR_ISOSUPERFICIE_3D` / `VITE_VISOR_ISOSUPERFICIE_3D` | apagada | Sólo Isosuperficie 3D (`Isosurface3DDialog`, id `isosurface3d`). |
| `VISOR_DOSE_MAPPING_3D` / `VITE_VISOR_DOSE_MAPPING_3D` | apagada | Sólo 3D Dose Mapping (`DoseMapping3D`, id `dose3d`). |
| `HEATMAP_GPU` / `VITE_HEATMAP_GPU` | apagada | Heat map del lienzo con el shader WebGPU; apagada = CPU con `doseFieldEngine` (el shader no está portado). |
| `DEPURACION_RENDER` / `VITE_DEPURACION_RENDER` | apagada | Dibuja sobre el lienzo los HUD de depuración del renderer (F436–F445, F621–F695). |
| `MENU_AVANZADO` / `VITE_MENU_AVANZADO` | apagada | Menú «Avanzado» de la barra superior (integraciones, rendimiento, CAD→Monte Carlo, agente de diseño, 3D en tiempo real). Apagada = sólo los 5 menús por etapa + Ayuda. |
| `MAPA_RF` / `VITE_MAPA_RF` | apagada (desde el 28-11-2026) | Mapa RF de Bluetooth LE 2.4 GHz para la telemetría del paciente en aislamiento de I-131: RSSI con el modelo multi-pared, zonas muertas, puntos calientes y gateway sugerido (Verificación → «Mapa RF (Bluetooth)»). No calcula dosis de blindaje. Ver [MAPA-RF.md](MAPA-RF.md). |
| `MAPA_RF_3D` / `VITE_MAPA_RF_3D` | apagada (desde el 28-11-2026) | Mapa RF 3D multi-señal: celular 700–3500 MHz, Wi-Fi 2.4/5/6 GHz, BLE, telemetría WMTS, repetidora/DAS y TV UHF, con atenuación por material y banda, cortes horizontales, volumen 3D en Babylon y fusión de mediciones (CSV/WebSocket, kriging/IDW) (Verificación → «Mapa RF 3D (multi-señal)»). Independiente de `MAPA_RF`. No calcula dosis. Ver [MAPA-RF-3D.md](MAPA-RF-3D.md). |
| `ELECTRONICA_TID_3D` / `VITE_ELECTRONICA_TID_3D` | apagada (desde el 29-11-2026) | Dentro del Mapa RF 3D (requiere `MAPA_RF_3D`): dosis total ionizante (Gy/año) en cada equipo electrónico con el paciente de I-131 y el blindaje del motor de dosis, semáforo frente a la susceptibilidad de sus componentes, heat map log (corte y volumen) superpuesto a la RF, cuarto plomado de ejemplo y búnker «Esquemático / Real» (GLB de equipos + cuarto glTF/IFC/STEP). No modifica el plano ni el blindaje. Ver [ELECTRONICA-TID-3D.md](ELECTRONICA-TID-3D.md) y [BUNKER-REAL-3D.md](BUNKER-REAL-3D.md). |
| `RF_JUNTAS_FDTD` / `VITE_RF_JUNTAS_FDTD` | apagada (desde el 29-11-2026) | Dentro del Mapa RF 3D (requiere `MAPA_RF_3D`): fuga de RF por juntas y puertas del cuarto plomado con la tabla de onda completa FDTD 2D precalculada (`herramientas/rf_onda_completa`, `src/data/rf/fugaJuntasFDTD.json`): rendijas, traslapes y pasacables como fuentes locales y pérdida equivalente por muro frente al tope de fuga supuesto. No calcula dosis. Ver [RF-ONDA-COMPLETA-JUNTAS.md](RF-ONDA-COMPLETA-JUNTAS.md). |
| `RF_SIONNA_MEDICIONES` / `VITE_RF_SIONNA_MEDICIONES` | apagada (desde el 29-11-2026) | Dentro del Mapa RF 3D: exportar la escena para Sionna RT (`herramientas/sionna_rt`), importar y comparar su malla (u otra externa) con el modelo, e importar el CSV del protocolo de medición hacia la fusión. Ver [RF-SIONNA-RT.md](RF-SIONNA-RT.md) y [RF-PROTOCOLO-MEDICION.md](RF-PROTOCOLO-MEDICION.md). |

## 2. Banderas en tiempo de ejecución (`featureFlags`, `src/lib/featureFlags.ts`)

| Bandera | Por omisión | Para qué sirve / estado |
|---|---|---|
| `webgpuHeatmap` | apagada | Histórica (C.14). Nadie la lee: el heat map GPU lo gobierna `HEATMAP_GPU`. |
| `advancedMonteCarlo` | apagada | Histórica (C.14). Sin consumidores. |
| `experimentalCV` | apagada | Histórica (C.14). Sin consumidores. |
| `canvasHighRiskCad` | apagada (`VITE_CANVAS_HIGH_RISK_CAD === 'true'`) | Herramientas CAD de alto riesgo del lienzo (`src/sections/CanvasArea.tsx`). Encendida en `.env.staging-cad.example`. |
| `canvasEventControllerV2` | apagada (requiere `VITE_CANVAS_HIGH_RISK_CAD` y `VITE_CANVAS_EVENT_CONTROLLER_V2` en `'true'`) | Controlador de eventos v2 del lienzo (`src/lib/canvas/eventControllerV2.ts`, `CanvasArea.tsx`). |
| `medical3DBabylonAdapter` | apagada (requiere `VITE_MEDICAL_3D_BABYLON_ADAPTER` y `VITE_MEDICAL_3D_BABYLON_RUNTIME` en `'true'`) | Adaptador heredado F311/F314 (`src/lib/medical3D/babylonRuntimeLoader.ts`, import con `@vite-ignore`). **No** es la vista Babylon activa (ésa es `VISOR_3D_BABYLON`). |
| `medical3DUnityExternalViewer` | apagada (requiere `VITE_MEDICAL_3D_UNITY_EXTERNAL_VIEWER === 'true'` y `VITE_MEDICAL_3D_UNITY_WEBGL_URL`) | Visor Unity WebGL externo. El enlace real lo arman `unityExternalViewerBridge.ts` / `unityWebglExportedBuild.ts` con la URL. |
| `realTimeCollaboration` | apagada | Histórica (C.14). Sin consumidores. |
| `aiPredictions` | **encendida** | Histórica (C.14). Sin consumidores en el código actual (sólo la cita el glosario). |
| `debugMode` | = `import.meta.env.DEV` (encendida en `npm run dev`, apagada en build) | Histórica (C.14). Sin consumidores. |

## 3. Otras banderas de compilación booleanas (activan integraciones opcionales)

| Variable | Por omisión | Para qué sirve | Archivo |
|---|---|---|---|
| `VITE_ENABLE_BACKEND` | apagada (`.env.example`: `false`) | Conecta el cliente tRPC al backend (también se activa si hay `radshield_backend_url` en localStorage). Apagada = app estática/offline. | `src/providers/trpc.tsx` |
| `VITE_ENABLE_SERVICE_WORKER` | apagada | Registra el Service Worker (PWA). | `src/hooks/useServiceWorker.ts` |
| `VITE_ENABLE_PACS_REAL` | apagada | PACS real contra Orthanc (`VITE_ORTHANC_URL`); apagada = modo demo. | `src/lib/pacsConfig.ts` |
| `VITE_ENABLE_PYODIDE_CDN` | apagada | Permite cargar Pyodide del CDN si no hay `VITE_PYODIDE_URL` local. | `src/lib/pyodideConfig.ts` |
| `VITE_ENABLE_OPENCV_CDN` | apagada | Permite cargar OpenCV.js del CDN si no hay `VITE_OPENCV_URL` local. | `src/hooks/useOpenCV.ts` |
| `VITE_MEDICAL_3D_UNITY_LOCAL_BUILD` | apagada | Usa el build Unity WebGL local (`public/unity/radshield-medical-3d/`). | `src/lib/medical3D/unityWebglExportedBuild.ts` |
| `VITE_MEDICAL_3D_UNITY_EXTERNAL_VIEWER` | apagada | Ver `medical3DUnityExternalViewer` (sección 2). | `src/lib/featureFlags.ts` |
| `VITE_MEDICAL_3D_BABYLON_ADAPTER`, `VITE_MEDICAL_3D_BABYLON_RUNTIME` | apagadas | Ver `medical3DBabylonAdapter` (sección 2). | `src/lib/featureFlags.ts` |
| `VITE_CANVAS_HIGH_RISK_CAD`, `VITE_CANVAS_EVENT_CONTROLLER_V2` | apagadas | Ver `canvasHighRiskCad` / `canvasEventControllerV2` (sección 2). | `src/lib/featureFlags.ts` |
| `VITE_ENABLE_WEB_SCRAPER` | apagada | Sólo aparece en `.env.example`; ningún código la lee. | `.env.example` |

## 4. Configuración (no booleana; vacía = función desactivada)

| Variable | Por omisión | Para qué sirve | Archivo |
|---|---|---|---|
| `VITE_EQUIPO_GLB_BASE` | vacía (no se pide ningún GLB) | Ruta de los GLB a escala real del equipo en la vista Babylon. | `src/lib/medical3D/modelosEquipoGlb.ts` |
| `VITE_EQUIPO_GLB_ORIENTACION_DEG` | 0 | Guiñada adicional de los GLB. | `src/lib/medical3D/modelosEquipoGlb.ts` |
| `VITE_WEB_IFC_URL` | vacía (IFC no disponible) | Ruta al módulo `web-ifc-api.js` (con su `.wasm`) para importar el cuarto en IFC en el búnker «Real». | `src/lib/medical3D/importarBunkerReal.ts` |
| `VITE_OCCT_IMPORT_URL` | vacía (STEP no disponible) | Ruta a `occt-import-js.js` (con su `.wasm`) para importar el cuarto o un blindaje en STEP. | `src/lib/medical3D/importarBunkerReal.ts` |
| `VITE_MEDICAL_3D_UNITY_WEBGL_URL` | vacía | URL publicada del visor Unity WebGL. | `src/lib/medical3D/unityExternalViewerBridge.ts` |
| `VITE_BACKEND_URL` | vacía (origen o `localhost:3000`) | URL del backend tRPC. | `src/providers/trpc.tsx` |
| `VITE_GAMMA_URL` | vacía | Servicio GAMMA (biblioteca de referencias en vivo). | `src/lib/gammaCliente.ts` |
| `VITE_ORTHANC_URL` | vacía | Servidor Orthanc del PACS real. | `src/lib/pacsConfig.ts` |
| `VITE_PYODIDE_URL`, `VITE_OPENCV_URL` | vacías | Bundles locales de Pyodide / OpenCV.js. | `src/lib/pyodideConfig.ts`, `src/hooks/useOpenCV.ts` |
| `VITE_LLM_PROVIDER` | `offline` | Proveedor LLM del asistente. | `src/lib/llm/providers.ts` |
| `VITE_OPENAI_API_KEY`, `VITE_OLLAMA_BASE_URL`, `VITE_LMSTUDIO_BASE_URL` | vacías | Credencial / URLs de proveedores LLM. | `src/lib/llm/providers.ts` |
| `VITE_CLOUD_API_URL` | vacía | Sincronización en la nube. | `src/lib/cloudSync.ts` |
| `VITE_KIMI_AUTH_URL` + `VITE_APP_ID` | vacías | Inicio de sesión OAuth (ambas necesarias). | `src/lib/authConfig.ts` |
| `VITE_SENTRY_DSN`, `VITE_APP_VERSION` | vacías | Reporte de errores Sentry y su versión. | `src/lib/sentry.ts` |
| `VITE_BASE_PATH` | `./` (CI: `/RadShieldMx/`) | Base del sitio (GitHub Pages). | `vite.config.ts` |

## Resumen: ¿cuáles siguen apagadas?

- **Encendida por omisión:** sólo `VISOR_3D_BABYLON` (vista 3D Babylon, visual) y la histórica `aiPredictions`
  (sin efecto: nadie la lee). `debugMode` sigue a `DEV` (sólo en `npm run dev`).
- **Apagadas:** `HEATMAP_GPU`, `MENU_AVANZADO`, `MAPA_RF`, `MAPA_RF_3D`, `ELECTRONICA_TID_3D`, `RF_JUNTAS_FDTD`, `RF_SIONNA_MEDICIONES`, `VISORES_EN_REVISION`, `VISOR_HEATMAP_AVANZADO`, `VISOR_ISODOSIS`,
  `VISOR_ISOSUPERFICIE_3D`, `VISOR_DOSE_MAPPING_3D`, `DEPURACION_RENDER`, y todas las demás de las secciones 2 y 3.

Las pruebas que fijan estos valores: `src/__tests__/dialogs/BabylonEquipoGlb.test.tsx` (Babylon encendida; GPU y menú
avanzado apagados) y `src/__tests__/lib/featureFlagsMotorDosis.test.ts` (visores en revisión, GPU).

## Calendario propuesto de reactivación (adelantado; PENDIENTE de autorización del propietario)

Propuesta del informe del 28-11-2026. **No sustituye** al calendario vigente de [STAGING.md](STAGING.md) §3 hasta que
el propietario lo autorice. Cada etapa sigue siendo un PR propio que cambia sólo sus líneas de `.env.staging`.

| Bandera | Etapa | Staging propuesto | Producción propuesta | Depende de | ¿Autoriza el propietario? |
|---|---|---|---|---|---|
| `VITE_VISOR_3D_BABYLON` | 1 | 27-11-2026 (hecho) | publicada (#79) | — | ya autorizada |
| `VITE_VISOR_ISODOSIS`, `VITE_VISOR_HEATMAP_AVANZADO` | 2 | 03-12-2026 | 17-12-2026 | prueba visor ↔ `doseFieldEngine` (ya verde); revisión del físico médico | sí |
| `VITE_VISOR_ISOSUPERFICIE_3D`, `VITE_VISOR_DOSE_MAPPING_3D` | 3 | 10-12-2026 | 08-01-2027 | etapa 2 en staging sin incidencias | sí |
| `VITE_HEATMAP_GPU` | 4 | 20-01-2027 | tras validación GPU = CPU | portar el shader WebGPU (hoy no existe) | sí |
| `VITE_MENU_AVANZADO` | 5 | sin fecha en el calendario adelantado | — | revisar cada entrada del menú | sí (fecha por decidir) |
| Limpieza (banderas históricas, `VISORES_EN_REVISION`) | 6 | 10-02-2027 | 10-02-2027 | etapas 2–4 publicadas | sí |
| `VITE_MAPA_RF`, `VITE_MAPA_RF_3D`, `VITE_ELECTRONICA_TID_3D` | fuera del calendario | por decidir | por decidir | PR #85, #87 y el de esta bandera fusionados; validación con mediciones (RF) y TLD/OSL (TID) | sí |
| `VITE_DEPURACION_RENDER`, `VITE_MEDICAL_3D_BABYLON_*`, `VITE_MEDICAL_3D_UNITY_*`, `VITE_CANVAS_*` | fuera del calendario | no se propone | — | herramientas de desarrollo o heredadas | — |
| `VITE_ENABLE_*` (backend, service worker, PACS, Pyodide/OpenCV CDN, web scraper) | fuera del calendario | según despliegue | — | infraestructura de cada sitio | sí (por sitio) |

## Calendario adelantado v2, en paralelo y sin vacaciones (29-11-2026; PENDIENTE de autorización)

Sustituye la propuesta anterior cuando el propietario la autorice. Hasta entonces sigue vigente
[STAGING.md](STAGING.md) §3. Cada cambio de staging es un PR propio que toca sólo `.env.staging` y
`stagingBanderas.test.ts`.

**Beta** quiere decir encendida en staging (Cloudflare), con la leyenda «beta / no validado» en el diálogo, y nunca en
el cálculo del blindaje.

| Bandera / entregable | Beta en staging | Producción | En qué se basa la fecha |
|---|---|---|---|
| Staging Cloudflare (#84) | 30-11-2026 | — | Lo enciende el propietario: inicia sesión en Cloudflare, unos 15 min. Sin esto no hay beta en línea |
| Revisar #88 y #89 | 30-11 → 01-12 | — | Autorización por número de PR; pruebas locales en verde |
| `VITE_VISOR_ISODOSIS`, `VITE_VISOR_HEATMAP_AVANZADO` (etapa 2) | 01-12 | 08-12 | Las pruebas visor ↔ motor ya pasan. El físico médico revisa del 01 al 05-12, y luego una semana en staging |
| `VITE_VISOR_ISOSUPERFICIE_3D`, `VITE_VISOR_DOSE_MAPPING_3D` (etapa 3) | 01-12, en paralelo con la 2 | 15-12 | Mismas pruebas y misma revisión. Dos semanas en staging, sin congelación de vacaciones |
| `VITE_MENU_AVANZADO` (etapa 5) | 08-12 | 22-12 | Auditoría de las entradas del menú del 01 al 07-12, independiente de los visores |
| `VITE_MAPA_RF`, `VITE_MAPA_RF_3D` | 01-12 | 18-12 como «guía»; validada el 08-01-2027 | Medición en el piloto de Toluca del 07 al 11-12; análisis del 14 al 16-12; criterio del protocolo §4 |
| `VITE_RF_SIONNA_MEDICIONES` | 02-12, tras fusionar #89 | 18-12 | Sólo exporta e importa, con riesgo bajo. Depende de la anterior |
| `VITE_RF_JUNTAS_FDTD` | 02-12 | 08-01-2027 | Gaps medidos con galgas y RSSI dentro y fuera del cuarto en la misma sesión de Toluca. Comparación del 14 al 18-12 |
| `VITE_ELECTRONICA_TID_3D` | 02-12, tras fusionar #88 | 15-01-2027 como beta (lectura OSL de un mes); validada ≈ 15-03-2027 | Dosímetros puestos el 07-12. Lectura parcial el 07-01 más una semana de laboratorio; lectura trimestral ≈ 07-03 |
| `VITE_HEATMAP_GPU` (etapa 4) | 21-12 | 11-01-2027 | Shader WGSL: tres semanas de desarrollo en paralelo desde el 30-11. Validar GPU = CPU en dos GPU: la NVIDIA del propietario y una integrada |
| Limpieza (etapa 6) | 18-01-2027 | 25-01-2027 | Etapas 2 a 5 con una semana en producción |

Se puede encender **ya** en beta, en cuanto staging esté activo y el PR correspondiente fusionado:

- los cuatro visores, cuyas pruebas ya pasan;
- `MAPA_RF` y `MAPA_RF_3D`;
- `ELECTRONICA_TID_3D` (#88);
- `RF_JUNTAS_FDTD` y `RF_SIONNA_MEDICIONES` (#89).

**No** se puede todavía:

- `HEATMAP_GPU`: el shader no existe;
- `MENU_AVANZADO`: falta la auditoría;
- `VITE_ENABLE_*`: dependen de la infraestructura de cada sitio.
