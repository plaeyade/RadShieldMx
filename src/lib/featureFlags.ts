/**
 * C.14: Feature Flags System
 * Toggle features without redeploying
 */
export interface FeatureFlags {
  webgpuHeatmap: boolean;
  advancedMonteCarlo: boolean;
  experimentalCV: boolean;
  canvasHighRiskCad: boolean;
  canvasEventControllerV2: boolean;
  medical3DBabylonAdapter: boolean;
  medical3DUnityExternalViewer: boolean;
  realTimeCollaboration: boolean;
  aiPredictions: boolean;
  debugMode: boolean;
}

const DEFAULT: FeatureFlags = {
  webgpuHeatmap: false,
  advancedMonteCarlo: false,
  experimentalCV: false,
  canvasHighRiskCad: import.meta.env.VITE_CANVAS_HIGH_RISK_CAD === 'true',
  canvasEventControllerV2:
    import.meta.env.VITE_CANVAS_HIGH_RISK_CAD === 'true' &&
    import.meta.env.VITE_CANVAS_EVENT_CONTROLLER_V2 === 'true',
  medical3DBabylonAdapter:
    import.meta.env.VITE_MEDICAL_3D_BABYLON_ADAPTER === 'true' &&
    import.meta.env.VITE_MEDICAL_3D_BABYLON_RUNTIME === 'true',
  medical3DUnityExternalViewer:
    import.meta.env.VITE_MEDICAL_3D_UNITY_EXTERNAL_VIEWER === 'true' &&
    Boolean(import.meta.env.VITE_MEDICAL_3D_UNITY_WEBGL_URL),
  realTimeCollaboration: false,
  aiPredictions: true,
  debugMode: import.meta.env.DEV,
};

const STORAGE_KEY = 'radshield_feature_flags';

function load(): FeatureFlags {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved ? { ...DEFAULT, ...JSON.parse(saved) } : DEFAULT;
  } catch { return { ...DEFAULT }; }
}

export const featureFlags = load();

export function isEnabled(flag: keyof FeatureFlags): boolean {
  return featureFlags[flag] ?? false;
}

export function toggle(flag: keyof FeatureFlags) {
  featureFlags[flag] = !featureFlags[flag];
  localStorage.setItem(STORAGE_KEY, JSON.stringify(featureFlags));
}

export function setFlag(flag: keyof FeatureFlags, value: boolean) {
  featureFlags[flag] = value;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(featureFlags));
}

export function getAll(): FeatureFlags {
  return { ...featureFlags };
}

export function reset() {
  Object.assign(featureFlags, DEFAULT);
  localStorage.removeItem(STORAGE_KEY);
}

// ───────────────────────────────────────────────────────────────
// Fase 1 del motor de dosis unificado (docs/plan-motores-calculo.md)
// Banderas de compilación: sólo se activan con variables VITE_* en el build, no desde localStorage,
// para que una preferencia guardada no reabra visores con dosis no físicas.
// ───────────────────────────────────────────────────────────────

/**
 * `false` (por omisión): los visores en revisión quedan inactivos — sin entrada en menús, barra
 * lateral ni paleta de comandos, y sin montarse — porque muestran dosis que no salen del motor
 * de campo (`doseFieldEngine`). Su código se conserva para reactivarlos uno por uno (Fase 5).
 */
export const VISORES_EN_REVISION: boolean = import.meta.env.VITE_VISORES_EN_REVISION === 'true';

/** `false`: el heat map del lienzo se calcula en CPU con `doseFieldEngine` (el shader WebGPU no está portado). */
export const HEATMAP_GPU: boolean = import.meta.env.VITE_HEATMAP_GPU === 'true';

/** `false`: no se dibujan sobre el lienzo los HUD de depuración del renderer (F436–F445, F621–F695). */
export const DEPURACION_RENDER: boolean = import.meta.env.VITE_DEPURACION_RENDER === 'true';

/**
 * Vista 3D Babylon (F455–F474 + GLB del equipo de la Fase 13) en Inspección 3D.
 *
 * **Activa por omisión** desde el 23-11-2026 (autorización del propietario, sólo para esta vista: `HEATMAP_GPU`,
 * `MENU_AVANZADO`, `VISORES_EN_REVISION` y `VISOR_*` siguen apagadas). Es visual: no calcula dosis ni cambia
 * el blindaje. @babylonjs/* se descarga en su chunk `vendor-babylon` sólo al abrir la vista con geometría y
 * WebGL disponible. Se apaga en el build con `VITE_VISOR_3D_BABYLON=false` (Babylon queda como rama muerta y
 * no se emite su chunk).
 */
// Expresión en línea (no `visor3DBabylonActivo(...)`) para que, con `=false`, Rollup la pliegue a `false` y elimine la rama.
export const VISOR_3D_BABYLON: boolean =
  import.meta.env.VITE_VISOR_3D_BABYLON !== 'false' && import.meta.env.VITE_VISOR_3D_BABYLON !== '0';

/** Regla de `VISOR_3D_BABYLON` y de `vite.config.ts`: activa salvo `'false'` / `'0'` explícito (para pruebas y scripts). */
export function visor3DBabylonActivo(valor: string | undefined): boolean {
  return valor !== 'false' && valor !== '0';
}

/**
 * Fase 12, paso 2: `false` (por omisión): la barra superior muestra sólo los 5 menús por etapa del flujo de diseño
 * (Proyecto y plano, Fuentes y cargas, Barreras y materiales, Verificación, Memoria y CNSNS) más Ayuda. Con `true`
 * aparece además el menú «Avanzado» (integraciones, rendimiento, CAD→Monte Carlo, agente de diseño, 3D en tiempo real).
 */
export const MENU_AVANZADO: boolean = import.meta.env.VITE_MENU_AVANZADO === 'true';

/**
 * Mapa RF (Bluetooth LE 2.4 GHz) para telemetría del paciente en aislamiento de I-131 (docs/MAPA-RF.md):
 * RSSI por modelo multi-pared, zonas muertas, puntos calientes y gateway sugerido. `false` por omisión: sin entrada
 * en el menú «Verificación» y sin montar el diálogo. No calcula dosis de blindaje ni toca el motor.
 */
export const MAPA_RF: boolean = import.meta.env.VITE_MAPA_RF === 'true';

/**
 * Mapa RF 3D multi-señal (docs/MAPA-RF-3D.md): celular, Wi-Fi, BLE, telemetría WMTS, DAS y TV UHF con atenuación por
 * material y banda, cortes horizontales, volumen 3D (Babylon) y fusión de mediciones (kriging/IDW). `false` por omisión:
 * sin entrada en «Verificación» y sin montar el diálogo. No calcula dosis ni toca el motor.
 */
export const MAPA_RF_3D: boolean = import.meta.env.VITE_MAPA_RF_3D === 'true';

/**
 * Electrónica en el cuarto de I-131 dentro del Mapa RF 3D (docs/ELECTRONICA-TID-3D.md, docs/BUNKER-REAL-3D.md): dosis
 * total ionizante (Gy/año) en cada equipo con el paciente de I-131 y el blindaje del motor de dosis, semáforo frente a
 * la susceptibilidad de sus componentes, heat map log (corte y volumen) superpuesto a la RF, cuarto plomado de ejemplo
 * y selector de búnker «Esquemático / Real» (GLB de equipos + cuarto importado glTF/IFC/STEP). Requiere `MAPA_RF_3D`.
 * `false` por omisión: el diálogo del Mapa RF 3D queda exactamente como antes.
 */
export const ELECTRONICA_TID_3D: boolean = import.meta.env.VITE_ELECTRONICA_TID_3D === 'true';

/**
 * Efectos de la radiación en la electrónica para TODOS los tipos de sala (docs/ELECTRONICA-SALAS.md): LINAC (fotones,
 * fotoneutrones > 10 MV, activación), ciclotrón, Gamma Knife, SPECT, PET/CT, inyección, radiofarmacia, CT, arco en C,
 * HDR, rayos X y mastografía; TID, fluencia de neutrones (NIEL, SEU), semáforo combinado dosis + señal RF, calibración
 * con la cámara de ionización, TG-203 e importación de la carga desde CURIE (agregados k ≥ 5). Vive dentro del panel de
 * `ELECTRONICA_TID_3D` (también debe estar encendida). `false` por omisión: el panel del I-131 queda exactamente igual.
 */
export const ELECTRONICA_SALAS: boolean = import.meta.env.VITE_ELECTRONICA_SALAS === 'true';

/**
 * Fuga de RF por juntas y puertas del cuarto plomado con onda completa (docs/RF-ONDA-COMPLETA-JUNTAS.md): tabla FDTD 2D
 * precalculada (herramientas/rf_onda_completa) de rendijas, traslapes y pasacables que el Mapa RF 3D suma como fuentes
 * locales, y pérdida equivalente por muro frente al tope de fuga supuesto. Requiere `MAPA_RF_3D`. `false` por omisión:
 * el diálogo queda exactamente como antes.
 */
export const RF_JUNTAS_FDTD: boolean = import.meta.env.VITE_RF_JUNTAS_FDTD === 'true';

/**
 * Puente con Sionna RT y mediciones del protocolo (docs/RF-SIONNA-RT.md, docs/RF-PROTOCOLO-MEDICION.md): exportar la
 * escena para el trazado de rayos, importar y comparar su malla (o la de otra herramienta) con el modelo multi-pared, e
 * importar el CSV del protocolo de medición (puntos, repeticiones, puerta) hacia la fusión. Requiere `MAPA_RF_3D`.
 * `false` por omisión.
 */
export const RF_SIONNA_MEDICIONES: boolean = import.meta.env.VITE_RF_SIONNA_MEDICIONES === 'true';

export const NOTA_VISOR_EN_REVISION = 'En revisión: se reactivará con el motor de dosis unificado';

/**
 * Identificadores (diálogo o comando, sin distinguir mayúsculas) de los visores en revisión:
 * Curvas Isodosis, 3D Dose Mapping, Heat Map Avanzado e Isosuperficie 3D.
 */
export const IDS_VISORES_EN_REVISION: readonly string[] = ['isodosis', 'dose3d', 'heatmap', 'isosurface3d'];

export function esVisorEnRevision(id: string): boolean {
  return IDS_VISORES_EN_REVISION.includes(id.toLowerCase());
}

// ───────────────────────────────────────────────────────────────
// Fase 5: una bandera por visor. Los cuatro ya están conectados a `doseFieldEngine` (vía
// `src/lib/visoresDosis.ts`) y tienen prueba visor ↔ motor, pero siguen INACTIVOS hasta que el
// responsable los autorice: todas en `false` por omisión, sólo se encienden con su variable VITE_*.
// ───────────────────────────────────────────────────────────────

// Etapa 2 en producción (08-12-2026): revisados y validados por el físico médico; activos salvo
// `'false'` / `'0'` explícito en el build (misma regla que `VISOR_3D_BABYLON`).
/** Heat Map Avanzado (`HeatMapViewer`), id `heatmap`. */
export const VISOR_HEATMAP_AVANZADO: boolean =
  import.meta.env.VITE_VISOR_HEATMAP_AVANZADO !== 'false' && import.meta.env.VITE_VISOR_HEATMAP_AVANZADO !== '0';
/** Curvas Isodosis (`IsodosisViewer`), id `isodosis`. */
export const VISOR_ISODOSIS: boolean =
  import.meta.env.VITE_VISOR_ISODOSIS !== 'false' && import.meta.env.VITE_VISOR_ISODOSIS !== '0';
// Etapa 3 en producción (PROPUESTA, pendiente de autorización por número de PR y de la constancia del físico médico):
// activos salvo `'false'` / `'0'` explícito en el build.
/** Isosuperficie 3D (`Isosurface3DDialog`), id `isosurface3d`. */
export const VISOR_ISOSUPERFICIE_3D: boolean =
  import.meta.env.VITE_VISOR_ISOSUPERFICIE_3D !== 'false' && import.meta.env.VITE_VISOR_ISOSUPERFICIE_3D !== '0';
/** 3D Dose Mapping (`DoseMapping3D`), id `dose3d`. */
export const VISOR_DOSE_MAPPING_3D: boolean =
  import.meta.env.VITE_VISOR_DOSE_MAPPING_3D !== 'false' && import.meta.env.VITE_VISOR_DOSE_MAPPING_3D !== '0';

/** Bandera propia de cada visor en revisión (id en minúsculas). */
export const BANDERAS_VISOR: Readonly<Record<string, boolean>> = {
  heatmap: VISOR_HEATMAP_AVANZADO,
  isodosis: VISOR_ISODOSIS,
  isosurface3d: VISOR_ISOSUPERFICIE_3D,
  dose3d: VISOR_DOSE_MAPPING_3D,
};

/**
 * ¿Se puede abrir/montar este visor? Siempre true para lo que no está en revisión; un visor en revisión
 * se habilita con `VISORES_EN_REVISION` (todos) o con su bandera propia (`BANDERAS_VISOR`).
 */
export function visorDisponible(
  id: string,
  habilitados: boolean = VISORES_EN_REVISION,
  banderas: Readonly<Record<string, boolean>> = BANDERAS_VISOR,
): boolean {
  return habilitados || !esVisorEnRevision(id) || banderas[id.toLowerCase()] === true;
}

/** Quita de una lista de menú las entradas de visores en revisión (mientras la bandera esté apagada). */
export function filtrarVisoresEnRevision<T>(
  items: readonly T[],
  idDe: (item: T) => string,
  habilitados: boolean = VISORES_EN_REVISION,
  banderas: Readonly<Record<string, boolean>> = BANDERAS_VISOR,
): T[] {
  return items.filter((item) => visorDisponible(idDe(item), habilitados, banderas));
}
