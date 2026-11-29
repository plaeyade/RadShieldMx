/**
 * Búnker «real»: importación de la geometría del cuarto y de los equipos para la escena Babylon (modo «Real» del
 * Mapa RF 3D, bandera VITE_ELECTRONICA_TID_3D). Documentación: docs/BUNKER-REAL-3D.md.
 *
 * Formatos:
 *   - glTF 2.0 / GLB: directo con el cargador glTF de Babylon (`babylonModulos`). Es también el formato de salida de
 *     los escaneos LiDAR / fotogrametría (Polycam, Scaniverse, Matterport → Blender → GLB).
 *   - IFC (BIM, ISO 16739): `web-ifc` (MPL-2.0), cargado en tiempo de ejecución desde `VITE_WEB_IFC_URL` (módulo ESM
 *     `web-ifc-api.js` con su `.wasm` al lado). Vacía → el formato se rechaza con un mensaje.
 *   - STEP (ISO 10303, AP203/214/242): `occt-import-js` (LGPL-2.1, OpenCascade en WASM), cargado desde
 *     `VITE_OCCT_IMPORT_URL` (`occt-import-js.js` con su `.wasm`). Vacía → el formato se rechaza con un mensaje.
 *
 * Ninguna de las dos bibliotecas WASM entra en el bundle ni en `package.json`: se sirven desde la ruta configurada
 * (p. ej. una carpeta local o un servidor interno) y se piden sólo al importar un archivo de ese formato.
 *
 * Convención de salida (igual que los GLB del equipo, `modelosEquipoGlb.ts`): metros, +Y arriba.
 */

export type FormatoBunker = 'gltf' | 'ifc' | 'step';

export function detectarFormato(nombre: string): FormatoBunker | null {
  const ext = nombre.toLowerCase().split('.').pop() ?? '';
  if (ext === 'glb' || ext === 'gltf') return 'gltf';
  if (ext === 'ifc') return 'ifc';
  if (ext === 'step' || ext === 'stp') return 'step';
  return null;
}

/** Malla triangular lista para Babylon (VertexData): metros, +Y arriba. */
export interface MallaImportada {
  nombre: string;
  posiciones: Float32Array;
  indices: Uint32Array;
  normales?: Float32Array;
  /** RGBA 0…1. */
  color: [number, number, number, number];
}

export interface CajaEnvolvente { min: [number, number, number]; max: [number, number, number] }

export function cajaEnvolvente(mallas: readonly MallaImportada[]): CajaEnvolvente | null {
  const min: [number, number, number] = [Infinity, Infinity, Infinity], max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const m of mallas) for (let k = 0; k + 2 < m.posiciones.length; k += 3) {
    for (let a = 0; a < 3; a++) { const v = m.posiciones[k + a]; if (v < min[a]) min[a] = v; if (v > max[a]) max[a] = v; }
  }
  return Number.isFinite(min[0]) ? { min, max } : null;
}

// ───────────────────────────── IFC (web-ifc) ─────────────────────────────

/** Subconjunto de la API de web-ifc que se usa (IfcAPI ≥ 0.0.40). */
export interface IfcApiMinima {
  OpenModel(data: Uint8Array, settings?: { COORDINATE_TO_ORIGIN?: boolean }): number;
  StreamAllMeshes(modelID: number, cb: (mesh: { expressID: number; geometries: { size(): number; get(i: number): { color: { x: number; y: number; z: number; w: number }; geometryExpressID: number; flatTransformation: number[] } } }) => void): void;
  GetGeometry(modelID: number, geometryExpressID: number): { GetVertexData(): number; GetVertexDataSize(): number; GetIndexData(): number; GetIndexDataSize(): number; delete?(): void };
  GetVertexArray(ptr: number, size: number): Float32Array;
  GetIndexArray(ptr: number, size: number): Uint32Array;
  CloseModel(modelID: number): void;
}

/** Aplica una matriz 4×4 en orden de columnas (la `flatTransformation` de web-ifc) a un punto. */
export function transformar(m: readonly number[], x: number, y: number, z: number): [number, number, number] {
  return [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
}

/**
 * Mallas de un modelo IFC. web-ifc entrega vértices intercalados (x, y, z, nx, ny, nz) ya en +Y arriba y en las
 * unidades del proyecto IFC convertidas a metros; cada geometría colocada trae su matriz y su color.
 */
export function mallasDesdeIFC(api: IfcApiMinima, bytes: Uint8Array): MallaImportada[] {
  const id = api.OpenModel(bytes, { COORDINATE_TO_ORIGIN: true });
  const out: MallaImportada[] = [];
  try {
    api.StreamAllMeshes(id, (mesh) => {
      for (let g = 0; g < mesh.geometries.size(); g++) {
        const pg = mesh.geometries.get(g);
        const geo = api.GetGeometry(id, pg.geometryExpressID);
        const v = api.GetVertexArray(geo.GetVertexData(), geo.GetVertexDataSize());
        const idx = api.GetIndexArray(geo.GetIndexData(), geo.GetIndexDataSize());
        const n = Math.floor(v.length / 6);
        const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
        const M = pg.flatTransformation;
        for (let k = 0; k < n; k++) {
          const p = transformar(M, v[6 * k], v[6 * k + 1], v[6 * k + 2]);
          pos.set(p, 3 * k);
          // Normal: sólo la parte de rotación (sin traslación).
          const q = transformar([...M.slice(0, 12), 0, 0, 0, 1], v[6 * k + 3], v[6 * k + 4], v[6 * k + 5]);
          const L = Math.hypot(q[0], q[1], q[2]) || 1;
          nor.set([q[0] / L, q[1] / L, q[2] / L], 3 * k);
        }
        out.push({ nombre: `ifc-${mesh.expressID}-${g}`, posiciones: pos, normales: nor, indices: Uint32Array.from(idx), color: [pg.color.x, pg.color.y, pg.color.z, pg.color.w] });
        geo.delete?.();
      }
    });
  } finally {
    api.CloseModel(id);
  }
  return out;
}

// ───────────────────────────── STEP (occt-import-js) ─────────────────────────────

export interface OcctMinimo {
  ReadStepFile(bytes: Uint8Array, params: Record<string, unknown> | null): {
    success: boolean;
    meshes: { name?: string; attributes: { position: { array: ArrayLike<number> }; normal?: { array: ArrayLike<number> } }; index: { array: ArrayLike<number> }; color?: [number, number, number] }[];
  };
}

/**
 * Mallas de un STEP. occt-import-js tesela el B-rep (BRepMesh) y, con `linearUnit: 'meter'`, convierte a metros.
 * El CAD suele ser +Z arriba: se pasa a +Y arriba con (x, y, z) → (x, z, −y).
 */
export function mallasDesdeSTEP(occt: OcctMinimo, bytes: Uint8Array, opciones: { zArriba?: boolean } = {}): MallaImportada[] {
  const r = occt.ReadStepFile(bytes, { linearUnit: 'meter', linearDeflectionType: 'bounding_box_ratio', linearDeflection: 0.002, angularDeflection: 0.5 });
  if (!r?.success) throw new Error('El archivo STEP no se pudo leer (OpenCascade)');
  const zArriba = opciones.zArriba ?? true;
  return r.meshes.map((m, i) => {
    const src = m.attributes.position.array, ns = m.attributes.normal?.array;
    const n = Math.floor(src.length / 3);
    const pos = new Float32Array(n * 3), nor = ns ? new Float32Array(n * 3) : undefined;
    for (let k = 0; k < n; k++) {
      const x = src[3 * k], y = src[3 * k + 1], z = src[3 * k + 2];
      pos.set(zArriba ? [x, z, -y] : [x, y, z], 3 * k);
      if (nor && ns) { const a = ns[3 * k], b = ns[3 * k + 1], c = ns[3 * k + 2]; nor.set(zArriba ? [a, c, -b] : [a, b, c], 3 * k); }
    }
    const c = m.color ?? [0.7, 0.72, 0.75];
    return { nombre: m.name || `step-${i}`, posiciones: pos, normales: nor, indices: Uint32Array.from(m.index.array), color: [c[0], c[1], c[2], 1] };
  });
}

// ───────────────────────────── Carga diferida de las bibliotecas WASM ─────────────────────────────

const limpiar = (v: string | undefined) => (v ?? '').trim();

/** Ruta del módulo ESM de web-ifc (`.../web-ifc-api.js`); vacía → IFC no disponible. */
export function urlWebIfc(valor: string | undefined = import.meta.env.VITE_WEB_IFC_URL): string | null {
  return limpiar(valor) || null;
}
/** Ruta del script de occt-import-js (`.../occt-import-js.js`); vacía → STEP no disponible. */
export function urlOcct(valor: string | undefined = import.meta.env.VITE_OCCT_IMPORT_URL): string | null {
  return limpiar(valor) || null;
}

export const MENSAJE_SIN_IFC = 'IFC no disponible: configura VITE_WEB_IFC_URL (web-ifc-api.js y su .wasm) o exporta el IFC a GLB (docs/BUNKER-REAL-3D.md).';
export const MENSAJE_SIN_STEP = 'STEP no disponible: configura VITE_OCCT_IMPORT_URL (occt-import-js.js y su .wasm) o exporta el STEP a GLB (docs/BUNKER-REAL-3D.md).';

/** Importa un módulo ESM por URL; si el servidor de desarrollo lo intercepta (archivos de `public/`), vía blob:. */
async function importarModulo(url: string): Promise<Record<string, unknown>> {
  try {
    return await import(/* @vite-ignore */ url);
  } catch {
    const texto = await (await fetch(url)).text();
    const blob = URL.createObjectURL(new Blob([texto], { type: 'text/javascript' }));
    try { return await import(/* @vite-ignore */ blob); } finally { URL.revokeObjectURL(blob); }
  }
}

async function cargarWebIfc(url: string): Promise<IfcApiMinima> {
  const mod = (await importarModulo(url)) as { IfcAPI: new () => IfcApiMinima & { SetWasmPath(p: string, abs?: boolean): void; Init(): Promise<void> } };
  const api = new mod.IfcAPI();
  api.SetWasmPath(new URL(url.slice(0, url.lastIndexOf('/') + 1), location.href).href, true);
  await api.Init();
  return api;
}

function cargarScript(url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = url; s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error(`No se pudo cargar ${url}`));
    document.head.appendChild(s);
  });
}

async function cargarOcct(url: string): Promise<OcctMinimo> {
  const g = globalThis as unknown as { occtimportjs?: (o?: unknown) => Promise<OcctMinimo> };
  if (!g.occtimportjs) await cargarScript(url);
  if (!g.occtimportjs) throw new Error('occt-import-js no expuso occtimportjs()');
  const base = url.slice(0, url.lastIndexOf('/') + 1);
  return g.occtimportjs({ locateFile: (f: string) => base + f });
}

/**
 * web-ifc y occt-import-js usan embind de Emscripten, que genera funciones con `new Function`: con la CSP de la app
 * (`script-src` sin `'unsafe-eval'`, index.html) el navegador lo bloquea. Se informa en vez de fallar en silencio.
 */
export const MENSAJE_CSP_EVAL =
  "La CSP de la app no permite 'unsafe-eval', que necesitan web-ifc / occt-import-js (embind). Convierte el archivo a GLB fuera de línea (IfcConvert, FreeCAD, Blender) o autoriza el cambio de CSP (docs/BUNKER-REAL-3D.md §1).";

export function esErrorCSP(e: unknown): boolean {
  return e instanceof EvalError || /unsafe-eval|Content Security Policy/i.test(String((e as Error)?.message ?? e));
}

/** IFC o STEP → mallas (para glTF/GLB se usa el cargador de Babylon directamente). */
export async function importarMallas(formato: 'ifc' | 'step', bytes: Uint8Array): Promise<MallaImportada[]> {
  try {
    return await importarMallasSinCSP(formato, bytes);
  } catch (e) {
    if (esErrorCSP(e)) throw new Error(MENSAJE_CSP_EVAL);
    throw e;
  }
}

async function importarMallasSinCSP(formato: 'ifc' | 'step', bytes: Uint8Array): Promise<MallaImportada[]> {
  if (formato === 'ifc') {
    const url = urlWebIfc();
    if (!url) throw new Error(MENSAJE_SIN_IFC);
    return mallasDesdeIFC(await cargarWebIfc(url), bytes);
  }
  const url = urlOcct();
  if (!url) throw new Error(MENSAJE_SIN_STEP);
  return mallasDesdeSTEP(await cargarOcct(url), bytes);
}

/** Ajuste del modelo importado al plano: escala, giro (°) y traslado (m) en el sistema de la escena RF. */
export interface AjusteModelo { escala: number; giro_deg: number; dx_m: number; dy_m: number; dz_m: number }
export const AJUSTE_POR_OMISION: AjusteModelo = { escala: 1, giro_deg: 0, dx_m: 0, dy_m: 0, dz_m: 0 };
