/**
 * Mapa RF 3D multi-señal — campo de nivel de señal en un volumen (bandera VITE_MAPA_RF_3D, apagada por omisión).
 * Documentación: docs/MAPA-RF-3D.md. Extiende el modelo multi-pared del Mapa RF v1 (mapaRF.ts) a 3D y a varias bandas:
 *
 *   Interior:  P(p) = PIRE + G_rx − [FSPL(d0, f) + 10·n·log10(d/d0) + Σ L_pared(f) + Σ L_losa(f)] − L_cuerpo
 *   Exterior:  P(p) = N_fachada + G_rx − Σ L_pared(f) − Σ L_losa(f) − L_cuerpo
 *
 * con d la distancia 3D y L(f) la pérdida de `perdidaBarreraRF` a la frecuencia de la capa (ITU-R P.2040-3,
 * Schelkunoff, Marcuvitz). Una pared vertical cuenta si el rayo cruza su traza en planta a una altura entre su base
 * (0) y su altura; la losa del techo cuenta si el rayo sale por el plafón dentro de la huella del edificio, y la del
 * piso si baja de z = 0. Sigue siendo rayo directo, sin reflexiones ni difracción (error típico 6–10 dB): el modo
 * «tiempo real» (fusionMediciones.ts) corrige el modelo con RSSI medido.
 *
 * Esto NO calcula dosis ni toca el motor de blindaje.
 */
import { perdidaBarreraRF, type BarreraRF, type DesglosePerdida } from './materialesRF';
import { fspl_dB, type ParedRF, type Punto } from './mapaRF';
import type { ServicioRF } from './bandasRF';

export interface ParedRF3D extends ParedRF {
  /** Altura de la pared (m). Por omisión, la del plafón. */
  altura_m?: number;
}

export interface EmisorInterior { id: string; nombre: string; x: number; y: number; z_m: number; pire_dBm: number }
export interface EmisorExterior {
  id: string; nombre: string;
  /** 0° = norte (arriba del plano, −y), 90° = este (+x). */
  azimut_deg: number;
  /** Ángulo sobre el horizonte desde el cuarto hacia la antena (°). */
  elevacion_deg: number;
  nivelFachada_dBm: number;
}

export interface Envolvente {
  /** Altura del plafón/losa superior (m). */
  techo_m: number;
  losaTecho: BarreraRF | null;
  losaPiso: BarreraRF | null;
}

export const ENVOLVENTE_POR_OMISION: Envolvente = {
  techo_m: 3,
  losaTecho: { capas: [{ material: 'concreto', espesor_mm: 150 }] },
  losaPiso: { capas: [{ material: 'concreto', espesor_mm: 150 }] },
};

export interface OpcionesCampo3D {
  escala_m_px: number;
  celda_m?: number;
  /** Alturas de los cortes (m). Por omisión 0.25 m a 0.25 m bajo el plafón, cada 0.5 m. */
  alturas_m?: number[];
  limites?: { x0: number; y0: number; x1: number; y1: number };
  envolvente?: Partial<Envolvente>;
  n?: number;
  d0_m?: number;
  grx_dBi?: number;
  topeFugaConductor_dB?: number;
  /** Sustituye la frecuencia del servicio (DAS con banda elegida). */
  f_MHz?: number;
  perdidaCuerpo_dB?: number;
}

export interface Campo3D {
  servicio: string;
  f_MHz: number;
  nx: number; ny: number; nz: number;
  x0: number; y0: number; celda_px: number; celda_m: number;
  alturas_m: number[];
  /** Nivel del mejor servidor (dBm), índice k = (iz·ny + j)·nx + i. */
  nivel: Float32Array;
  /** Índice del emisor que da el mejor nivel en cada celda. */
  servidor: Uint8Array;
  umbral_dBm: number;
  margen_dB: number;
  perdidasPared: Record<string, DesglosePerdida>;
  /** Huella del edificio (px) usada para techo y piso. */
  huella: { x0: number; y0: number; x1: number; y1: number };
}

/** Intersección del segmento AB con la pared CD en planta: parámetro t ∈ (0,1) sobre AB, o null. */
export function cruceEnPlanta(a: Punto, b: Punto, c: Punto, d: Punto): number | null {
  const rx = b.x - a.x, ry = b.y - a.y, sx = d.x - c.x, sy = d.y - c.y;
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-12) return null;
  const t = ((c.x - a.x) * sy - (c.y - a.y) * sx) / den;
  const u = ((c.x - a.x) * ry - (c.y - a.y) * rx) / den;
  if (t <= 0 || t >= 1 || u < 0 || u > 1) return null;
  return t;
}

export function huellaDeParedes(paredes: readonly ParedRF[]): { x0: number; y0: number; x1: number; y1: number } {
  const xs = paredes.flatMap((w) => [w.x1, w.x2]), ys = paredes.flatMap((w) => [w.y1, w.y2]);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

const dentroHuella = (p: Punto, h: { x0: number; y0: number; x1: number; y1: number }) => p.x >= h.x0 && p.x <= h.x1 && p.y >= h.y0 && p.y <= h.y1;

interface Contexto {
  paredes: readonly ParedRF3D[];
  env: Envolvente;
  huella: { x0: number; y0: number; x1: number; y1: number };
  f_GHz: number;
  tope: number;
  perdidas: Record<string, DesglosePerdida>;
}

function perdidaPared(ctx: Contexto, w: ParedRF3D): number {
  return (ctx.perdidas[w.id] ??= perdidaBarreraRF(w.barrera, { f_GHz: ctx.f_GHz, topeFugaConductor_dB: ctx.tope })).total_dB;
}
const cacheLosa = new WeakMap<BarreraRF, Map<string, number>>();
function perdidaLosa(ctx: Contexto, losa: BarreraRF | null): number {
  if (!losa) return 0;
  let m = cacheLosa.get(losa);
  if (!m) cacheLosa.set(losa, (m = new Map()));
  const k = `${ctx.f_GHz}|${ctx.tope}`;
  if (!m.has(k)) m.set(k, perdidaBarreraRF(losa, { f_GHz: ctx.f_GHz, topeFugaConductor_dB: ctx.tope }).total_dB);
  return m.get(k)!;
}

/**
 * Pérdidas por obstáculos (dB) del rayo entre A (px, z en m) y B. Las paredes cuentan si el cruce queda entre 0 y
 * su altura; las losas si el rayo atraviesa z = techo o z = 0 dentro de la huella.
 */
export function perdidaObstaculos3D(ctx: Contexto, a: Punto & { z: number }, b: Punto & { z: number }, excluir?: string): { dB: number; paredes: string[]; losas: number } {
  let L = 0, losas = 0;
  const cruzadas: string[] = [];
  for (const w of ctx.paredes) {
    if (excluir && w.id === excluir) continue;
    const t = cruceEnPlanta(a, b, { x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 });
    if (t == null) continue;
    const z = a.z + t * (b.z - a.z);
    const h = w.altura_m ?? ctx.env.techo_m;
    if (z < 0 || z > h) continue;
    L += perdidaPared(ctx, w);
    cruzadas.push(w.id);
  }
  for (const [plano, losa] of [[ctx.env.techo_m, ctx.env.losaTecho], [0, ctx.env.losaPiso]] as const) {
    if ((a.z - plano) * (b.z - plano) >= 0) continue;
    const t = (plano - a.z) / (b.z - a.z);
    const p = { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };
    if (!dentroHuella(p, ctx.huella)) continue;
    L += perdidaLosa(ctx, losa);
    losas++;
  }
  return { dB: L, paredes: cruzadas, losas };
}

export function alturasPorOmision(techo_m: number, paso_m = 0.5): number[] {
  const z: number[] = [];
  for (let h = 0.25; h <= techo_m - 0.25 + 1e-9; h += paso_m) z.push(Math.round(h * 100) / 100);
  return z.length ? z : [techo_m / 2];
}

/** Calcula el campo 3D (mejor servidor) de un servicio con sus emisores interiores y exteriores. */
export function calcularCampo3D(
  servicio: ServicioRF,
  paredes: readonly ParedRF3D[],
  emisores: { interiores?: readonly EmisorInterior[]; exteriores?: readonly EmisorExterior[] },
  opciones: OpcionesCampo3D,
): Campo3D {
  const esc = opciones.escala_m_px;
  if (!(esc > 0)) throw new Error('Escala del plano inválida');
  if (!paredes.length) throw new Error('El plano no tiene muros');
  const ints = emisores.interiores ?? [], exts = emisores.exteriores ?? [];
  if (!ints.length && !exts.length) throw new Error(`«${servicio.nombre}» no tiene emisores`);
  if (ints.length + exts.length > 255) throw new Error('Demasiados emisores (máx. 255)');
  const env: Envolvente = { ...ENVOLVENTE_POR_OMISION, ...(opciones.envolvente ?? {}) };
  const f_MHz = opciones.f_MHz ?? servicio.f_MHz;
  const ctx: Contexto = { paredes, env, huella: huellaDeParedes(paredes), f_GHz: f_MHz / 1000, tope: opciones.topeFugaConductor_dB ?? 60, perdidas: {} };
  const n = opciones.n ?? 2, d0 = opciones.d0_m ?? 1, grx = opciones.grx_dBi ?? 0;
  const cuerpo = opciones.perdidaCuerpo_dB ?? servicio.perdidaCuerpo_dB;
  const celda_m = opciones.celda_m ?? 0.25;
  const celda_px = celda_m / esc;
  const m = 1.5 / esc;
  const lim = opciones.limites ?? { x0: ctx.huella.x0 - m, y0: ctx.huella.y0 - m, x1: ctx.huella.x1 + m, y1: ctx.huella.y1 + m };
  const nx = Math.max(1, Math.ceil((lim.x1 - lim.x0) / celda_px));
  const ny = Math.max(1, Math.ceil((lim.y1 - lim.y0) / celda_px));
  const alturas = opciones.alturas_m?.length ? [...opciones.alturas_m].sort((p, q) => p - q) : alturasPorOmision(env.techo_m);
  const nz = alturas.length;
  if (nx * ny * nz > 400_000) throw new Error('Malla 3D demasiado fina: aumenta la celda o reduce los cortes');
  const N = nx * ny * nz;
  const nivel = new Float32Array(N).fill(Number.NEGATIVE_INFINITY);
  const servidor = new Uint8Array(N);
  const fspl0 = fspl_dB(d0, ctx.f_GHz);
  // Emisores exteriores: un punto lejano (1 km) en la dirección de llegada; la distancia no se cuenta (nivel de fachada).
  const lejos_px = 1000 / esc;
  const dirs = exts.map((e) => {
    const az = (e.azimut_deg * Math.PI) / 180, el = (e.elevacion_deg * Math.PI) / 180;
    return { dx: Math.sin(az), dy: -Math.cos(az), tanEl: Math.tan(el) };
  });
  for (let iz = 0; iz < nz; iz++) {
    const z = alturas[iz];
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const k = (iz * ny + j) * nx + i;
        const p = { x: lim.x0 + (i + 0.5) * celda_px, y: lim.y0 + (j + 0.5) * celda_px, z };
        let mejor = Number.NEGATIVE_INFINITY, s = 0;
        ints.forEach((e, t) => {
          const d = Math.max(Math.hypot((p.x - e.x) * esc, (p.y - e.y) * esc, p.z - e.z_m), 0.1);
          const L = fspl0 + 10 * n * Math.log10(d / d0) + perdidaObstaculos3D(ctx, { x: e.x, y: e.y, z: e.z_m }, p).dB;
          const v = e.pire_dBm + grx - L - cuerpo;
          if (v > mejor) { mejor = v; s = t; }
        });
        exts.forEach((e, t) => {
          const dd = dirs[t];
          const lejos = { x: p.x + dd.dx * lejos_px, y: p.y + dd.dy * lejos_px, z: p.z + dd.tanEl * 1000 };
          const v = e.nivelFachada_dBm + grx - perdidaObstaculos3D(ctx, p, lejos).dB - cuerpo;
          if (v > mejor) { mejor = v; s = ints.length + t; }
        });
        nivel[k] = mejor;
        servidor[k] = s;
      }
    }
  }
  return {
    servicio: servicio.id, f_MHz, nx, ny, nz, x0: lim.x0, y0: lim.y0, celda_px, celda_m, alturas_m: alturas,
    nivel, servidor, umbral_dBm: servicio.umbral_dBm, margen_dB: servicio.margen_dB, perdidasPared: ctx.perdidas, huella: ctx.huella,
  };
}

/** Corte horizontal a la altura z (m), con interpolación lineal entre los dos niveles más cercanos. */
export function corteHorizontal(c: Pick<Campo3D, 'nx' | 'ny' | 'nz' | 'alturas_m' | 'nivel'>, z_m: number): Float32Array {
  const A = c.nx * c.ny, h = c.alturas_m;
  const out = new Float32Array(A);
  if (c.nz === 1 || z_m <= h[0]) { out.set(c.nivel.subarray(0, A)); return out; }
  if (z_m >= h[c.nz - 1]) { out.set(c.nivel.subarray((c.nz - 1) * A, c.nz * A)); return out; }
  let iz = 0;
  while (iz < c.nz - 2 && h[iz + 1] < z_m) iz++;
  const w = (z_m - h[iz]) / (h[iz + 1] - h[iz]);
  for (let k = 0; k < A; k++) out[k] = (1 - w) * c.nivel[iz * A + k] + w * c.nivel[(iz + 1) * A + k];
  return out;
}

/** Nivel del modelo en un punto (m), trilineal en la malla (fuera de ella, el borde más cercano). */
export function nivelEnPunto(c: Campo3D, x_m: number, y_m: number, z_m: number, nivel: Float32Array = c.nivel): number {
  const esc = c.celda_m / c.celda_px;
  const fx = (x_m / esc - c.x0) / c.celda_px - 0.5, fy = (y_m / esc - c.y0) / c.celda_px - 0.5;
  const cl = (v: number, mx: number) => Math.max(0, Math.min(mx, v));
  const x = cl(fx, c.nx - 1), y = cl(fy, c.ny - 1);
  const i0 = Math.floor(x), j0 = Math.floor(y), i1 = Math.min(i0 + 1, c.nx - 1), j1 = Math.min(j0 + 1, c.ny - 1);
  const tx = x - i0, ty = y - j0;
  const h = c.alturas_m;
  let iz0 = 0, wz = 0;
  if (c.nz > 1 && z_m > h[0]) {
    if (z_m >= h[c.nz - 1]) iz0 = c.nz - 1;
    else { while (iz0 < c.nz - 2 && h[iz0 + 1] < z_m) iz0++; wz = (z_m - h[iz0]) / (h[iz0 + 1] - h[iz0]); }
  }
  const iz1 = Math.min(iz0 + 1, c.nz - 1);
  const v = (i: number, j: number, iz: number) => nivel[(iz * c.ny + j) * c.nx + i];
  const capa = (iz: number) => (1 - ty) * ((1 - tx) * v(i0, j0, iz) + tx * v(i1, j0, iz)) + ty * ((1 - tx) * v(i0, j1, iz) + tx * v(i1, j1, iz));
  return (1 - wz) * capa(iz0) + wz * capa(iz1);
}

export interface Cobertura { buena: number; marginal: number; sinServicio: number }

/** Fracción de celdas buenas (≥ umbral + margen), marginales y sin servicio en un corte o en todo el volumen. */
export function cobertura(valores: ArrayLike<number>, umbral_dBm: number, margen_dB: number): Cobertura {
  let b = 0, m = 0, s = 0;
  for (let k = 0; k < valores.length; k++) {
    const v = valores[k];
    if (v >= umbral_dBm + margen_dB) b++; else if (v >= umbral_dBm) m++; else s++;
  }
  const N = Math.max(1, valores.length);
  return { buena: b / N, marginal: m / N, sinServicio: s / N };
}

/**
 * Evaluador puntual del mismo modelo (sin la pérdida por el cuerpo): lo usa la corrección local por juntas
 * (fugaJuntas.ts, bandera VITE_RF_JUNTAS_FDTD) para obtener el nivel incidente en cada lado de una junta y la pérdida
 * de los demás muros entre la junta y cada celda. `excluir` omite el muro que contiene la junta.
 */
export interface EvaluadorNivel3D {
  f_GHz: number; n: number; d0_m: number; grx_dBi: number; fspl0_dB: number; cuerpo_dB: number; escala_m_px: number;
  /** Mejor nivel (dBm) en el punto p (x, y en px; z en m), sin cuerpo. */
  nivelSinCuerpo(p: Punto & { z: number }, excluir?: string): number;
  /** Pérdida de muros y losas entre a y b (dB). */
  obstaculos(a: Punto & { z: number }, b: Punto & { z: number }, excluir?: string): number;
}

export function crearEvaluadorNivel3D(
  servicio: ServicioRF,
  paredes: readonly ParedRF3D[],
  emisores: { interiores?: readonly EmisorInterior[]; exteriores?: readonly EmisorExterior[] },
  opciones: OpcionesCampo3D,
): EvaluadorNivel3D {
  const esc = opciones.escala_m_px;
  const env: Envolvente = { ...ENVOLVENTE_POR_OMISION, ...(opciones.envolvente ?? {}) };
  const f_MHz = opciones.f_MHz ?? servicio.f_MHz;
  const ctx: Contexto = { paredes, env, huella: huellaDeParedes(paredes), f_GHz: f_MHz / 1000, tope: opciones.topeFugaConductor_dB ?? 60, perdidas: {} };
  const n = opciones.n ?? 2, d0 = opciones.d0_m ?? 1, grx = opciones.grx_dBi ?? 0;
  const fspl0 = fspl_dB(d0, ctx.f_GHz);
  const ints = emisores.interiores ?? [], exts = emisores.exteriores ?? [];
  const lejos_px = 1000 / esc;
  const dirs = exts.map((e) => {
    const az = (e.azimut_deg * Math.PI) / 180, el = (e.elevacion_deg * Math.PI) / 180;
    return { dx: Math.sin(az), dy: -Math.cos(az), tanEl: Math.tan(el) };
  });
  return {
    f_GHz: ctx.f_GHz, n, d0_m: d0, grx_dBi: grx, fspl0_dB: fspl0, escala_m_px: esc,
    cuerpo_dB: opciones.perdidaCuerpo_dB ?? servicio.perdidaCuerpo_dB,
    nivelSinCuerpo(p, excluir) {
      let mejor = Number.NEGATIVE_INFINITY;
      for (const e of ints) {
        const d = Math.max(Math.hypot((p.x - e.x) * esc, (p.y - e.y) * esc, p.z - e.z_m), 0.1);
        const v = e.pire_dBm + grx - (fspl0 + 10 * n * Math.log10(d / d0) + perdidaObstaculos3D(ctx, { x: e.x, y: e.y, z: e.z_m }, p, excluir).dB);
        if (v > mejor) mejor = v;
      }
      exts.forEach((e, t) => {
        const dd = dirs[t];
        const lejos = { x: p.x + dd.dx * lejos_px, y: p.y + dd.dy * lejos_px, z: p.z + dd.tanEl * 1000 };
        const v = e.nivelFachada_dBm + grx - perdidaObstaculos3D(ctx, p, lejos, excluir).dB;
        if (v > mejor) mejor = v;
      });
      return mejor;
    },
    obstaculos: (a, b, excluir) => perdidaObstaculos3D(ctx, a, b, excluir).dB,
  };
}
