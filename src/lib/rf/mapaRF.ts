/**
 * Mapa RF (Bluetooth LE 2.4 GHz) sobre la planta de RadShield — versión 1: modelo multi-pared.
 * Bandera VITE_MAPA_RF (apagada por omisión). Documentación: docs/MAPA-RF.md.
 *
 *   PL(d) = FSPL(d0) + 10·n·log10(d/d0) + Σ L_pared        (COST 231 multi-wall, con L_c = 0)
 *   RSSI  = P_tx + G_tx + G_rx − PL − L_cuerpo
 *
 * FSPL(d0 = 1 m) = 20·log10(4π·d0·f/c) ≈ 40.2 dB a 2.44 GHz. Con n = 2 el modelo es espacio libre más paredes
 * explícitas; ITU-R P.1238 usa N = 10·n = 28–30 (residencial/oficina, 1.8–2 GHz) cuando las paredes NO se dibujan.
 * L_pared sale de `perdidaBarreraRF` (ITU-R P.2040-3, Schelkunoff, Marcuvitz). Se cuenta una vez por pared cruzada
 * por el rayo directo, sin corrección por ángulo (convención del modelo multi-pared). No hay trazado de rayos ni
 * difracción en la v1: los huecos de puerta sin dibujar como pared se tratan como aire.
 *
 * Esto NO es un cálculo de dosis y no toca el motor de blindaje: lee la geometría y escribe sólo su propio resultado.
 */
import type { Barrier, FloorPlan } from '@/types/radshield';
import { codigoCatalogo } from '@/lib/shieldingMath';
import {
  C0, F_BLE_GHZ, PERDIDA_CUERPO_DB, TOPE_FUGA_CONDUCTOR_DB, materialRFDeCodigo, perdidaBarreraRF,
  type BarreraRF, type DesglosePerdida,
} from './materialesRF';
import { dosisAcumulada_Gy, nivelTID, tasaDosisPuntual_uGy_h, T12_FISICO_I131_H, type NivelTID } from './radiacionYSenal';

export interface Punto { x: number; y: number }

export interface ParedRF {
  id: string;
  nombre: string;
  x1: number; y1: number; x2: number; y2: number; // px del plano
  barrera: BarreraRF;
  /** De dónde salió el espesor: capas del preset, espesor instalado, espesor requerido o supuesto. */
  origenEspesor: 'capas' | 'instalado' | 'requerido' | 'supuesto' | 'manual';
}

export interface TransmisorRF { id: string; nombre: string; x: number; y: number }

export interface ParametrosEnlace {
  ptx_dBm: number;
  gtx_dBi: number;
  grx_dBi: number;
  sensibilidad_dBm: number;
  /** Margen de desvanecimiento por sombra y multitrayecto exigido sobre la sensibilidad. */
  margen_dB: number;
  /** Exponente de pérdida con la distancia (2 = espacio libre + paredes explícitas). */
  n: number;
  perdidaCuerpo_dB: number;
  f_GHz: number;
  topeFugaConductor_dB: number;
  d0_m: number;
}

export const ENLACE_POR_OMISION: ParametrosEnlace = {
  ptx_dBm: 0, // potencia típica de un wearable BLE
  gtx_dBi: 0,
  grx_dBi: 0,
  sensibilidad_dBm: -90, // con margen sobre las −93…−97 dBm típicas de hojas de datos (1M PHY)
  margen_dB: 10,
  n: 2,
  perdidaCuerpo_dB: PERDIDA_CUERPO_DB.omision,
  f_GHz: F_BLE_GHZ,
  topeFugaConductor_dB: TOPE_FUGA_CONDUCTOR_DB,
  d0_m: 1,
};

export interface ParametrosDosisElectronica {
  actividad_MBq: number;
  estancia_h: number;
  t12Efectiva_h: number;
}

export const DOSIS_ELECTRONICA_POR_OMISION: ParametrosDosisElectronica = {
  actividad_MBq: 7400, // 200 mCi, ablación de cáncer diferenciado de tiroides
  estancia_h: 72,
  t12Efectiva_h: T12_FISICO_I131_H, // conservador: sin eliminación biológica
};

export interface OpcionesMapa {
  escala_m_px: number;
  celda_m?: number;
  /** Rectángulo de cálculo (px). Por omisión: caja de paredes y transmisores con 2 m de margen. */
  limites?: { x0: number; y0: number; x1: number; y1: number };
  /** Zona controlada (polígono en px): el gateway se busca fuera de ella. */
  zonaControlada?: Punto[];
  enlace?: Partial<ParametrosEnlace>;
  dosis?: ParametrosDosisElectronica | null;
  maxPuntosCalientes?: number;
}

export type ClaseCelda = 0 | 1 | 2; // 0 = zona muerta, 1 = marginal, 2 = buena

export interface ZonaMuerta { celdas: number; area_m2: number; centroide: Punto }
export interface PuntoRF extends Punto { rssi_dBm: number; margen_dB: number; dentroZona: boolean; dosis_Gy?: number; nivelTID?: NivelTID }

export interface MapaRF {
  nx: number; ny: number;
  x0: number; y0: number; // px de la esquina superior izquierda
  celda_px: number; celda_m: number;
  enlace: ParametrosEnlace;
  /** RSSI del peor transmisor (posición del paciente más desfavorable) por celda, fila mayor. */
  rssiPeor: Float32Array;
  rssiPorTx: Float32Array[];
  clase: Uint8Array;
  dentroZona: Uint8Array;
  /** Dosis acumulada en la electrónica (Gy) por celda, si se pidió la capa. */
  dosis_Gy: Float32Array | null;
  zonasMuertas: ZonaMuerta[];
  puntosCalientes: PuntoRF[];
  /** Mejor ubicación de gateway fuera de la zona controlada (o null si no hay celdas fuera). */
  gateway: PuntoRF | null;
  /** Si el gateway exterior no cumple el margen: repetidor interior con buen enlace y menor dosis. */
  repetidorInterior: PuntoRF | null;
  perdidasPared: Record<string, DesglosePerdida>;
}

/** FSPL a la distancia d0 (dB). */
export function fspl_dB(d_m: number, f_GHz = F_BLE_GHZ): number {
  return 20 * Math.log10((4 * Math.PI * d_m * f_GHz * 1e9) / C0);
}

/**
 * ¿Cruza el rayo AB la pared CD? A y B deben quedar en lados opuestos de la pared (estricto); los extremos de la
 * pared cuentan como pared (no estricto), para que un rayo que pasa justo por una esquina no se cuele entre dos
 * muros. En una esquina se cuentan los dos muros (conservador).
 */
export function seCruzan(a: Punto, b: Punto, c: Punto, d: Punto): boolean {
  const o = (p: Punto, q: Punto, r: Punto) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const d1 = o(c, d, a), d2 = o(c, d, b), d3 = o(a, b, c), d4 = o(a, b, d);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && d3 * d4 <= 0;
}

export function puntoEnPoligono(p: Punto, poli: readonly Punto[]): boolean {
  let dentro = false;
  for (let i = 0, j = poli.length - 1; i < poli.length; j = i++) {
    const a = poli[i], b = poli[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) dentro = !dentro;
  }
  return dentro;
}

/** Pérdida de trayecto (dB) entre dos puntos del plano, con el desglose de paredes cruzadas. */
export function perdidaTrayecto_dB(
  a: Punto, b: Punto, paredes: readonly ParedRF[], escala_m_px: number, enlace: ParametrosEnlace,
  perdidas: Record<string, DesglosePerdida> = {},
): { total_dB: number; paredes: string[] } {
  const d = Math.max(Math.hypot(b.x - a.x, b.y - a.y) * escala_m_px, enlace.d0_m * 0.1);
  let L = fspl_dB(enlace.d0_m, enlace.f_GHz) + 10 * enlace.n * Math.log10(Math.max(d, 1e-3) / enlace.d0_m);
  const cruzadas: string[] = [];
  for (const w of paredes) {
    if (!seCruzan(a, b, { x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 })) continue;
    const p = perdidas[w.id] ?? (perdidas[w.id] = perdidaBarreraRF(w.barrera, { f_GHz: enlace.f_GHz, topeFugaConductor_dB: enlace.topeFugaConductor_dB }));
    L += p.total_dB;
    cruzadas.push(w.id);
  }
  return { total_dB: L, paredes: cruzadas };
}

export function rssi_dBm(perdida_dB: number, enlace: ParametrosEnlace): number {
  return enlace.ptx_dBm + enlace.gtx_dBi + enlace.grx_dBi - perdida_dB - enlace.perdidaCuerpo_dB;
}

export function claseRSSI(rssi: number, enlace: ParametrosEnlace): ClaseCelda {
  if (rssi < enlace.sensibilidad_dBm) return 0;
  if (rssi < enlace.sensibilidad_dBm + enlace.margen_dB) return 1;
  return 2;
}

/** Calcula el mapa de RSSI, zonas muertas, puntos calientes y la ubicación sugerida del gateway. */
export function calcularMapaRF(paredes: readonly ParedRF[], transmisores: readonly TransmisorRF[], opciones: OpcionesMapa): MapaRF {
  const enlace: ParametrosEnlace = { ...ENLACE_POR_OMISION, ...(opciones.enlace ?? {}) };
  const esc = opciones.escala_m_px;
  if (!(esc > 0)) throw new Error('Escala del plano inválida');
  if (transmisores.length === 0) throw new Error('Hace falta al menos una posición del paciente (transmisor)');
  const celda_m = opciones.celda_m ?? 0.25;
  const celda_px = celda_m / esc;
  const lim = opciones.limites ?? limitesPorOmision(paredes, transmisores, esc);
  const nx = Math.max(1, Math.ceil((lim.x1 - lim.x0) / celda_px));
  const ny = Math.max(1, Math.ceil((lim.y1 - lim.y0) / celda_px));
  if (nx * ny > 250_000) throw new Error('Malla demasiado fina: aumenta el tamaño de celda');
  const N = nx * ny;
  const perdidas: Record<string, DesglosePerdida> = {};
  const rssiPorTx = transmisores.map(() => new Float32Array(N));
  const rssiPeor = new Float32Array(N).fill(Number.POSITIVE_INFINITY);
  const dentroZona = new Uint8Array(N);
  const dosis = opciones.dosis ? new Float32Array(N) : null;
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      const p = { x: lim.x0 + (i + 0.5) * celda_px, y: lim.y0 + (j + 0.5) * celda_px };
      dentroZona[k] = opciones.zonaControlada && opciones.zonaControlada.length >= 3 && puntoEnPoligono(p, opciones.zonaControlada) ? 1 : 0;
      let tasaMax = 0;
      transmisores.forEach((tx, t) => {
        const r = rssi_dBm(perdidaTrayecto_dB(tx, p, paredes, esc, enlace, perdidas).total_dB, enlace);
        rssiPorTx[t][k] = r;
        if (r < rssiPeor[k]) rssiPeor[k] = r;
        if (dosis) tasaMax = Math.max(tasaMax, tasaDosisPuntual_uGy_h(opciones.dosis!.actividad_MBq, Math.hypot(p.x - tx.x, p.y - tx.y) * esc));
      });
      if (dosis) dosis[k] = dosisAcumulada_Gy(tasaMax, opciones.dosis!.estancia_h, opciones.dosis!.t12Efectiva_h);
    }
  }
  const clase = new Uint8Array(N);
  for (let k = 0; k < N; k++) clase[k] = claseRSSI(rssiPeor[k], enlace);

  const centro = (k: number): Punto => ({ x: lim.x0 + ((k % nx) + 0.5) * celda_px, y: lim.y0 + (Math.floor(k / nx) + 0.5) * celda_px });
  const punto = (k: number): PuntoRF => {
    const c = centro(k);
    const pr: PuntoRF = { ...c, rssi_dBm: rssiPeor[k], margen_dB: rssiPeor[k] - enlace.sensibilidad_dBm, dentroZona: dentroZona[k] === 1 };
    if (dosis) { pr.dosis_Gy = dosis[k]; pr.nivelTID = nivelTID(dosis[k]); }
    return pr;
  };

  // Zonas muertas: componentes conexas (vecindad 4) de celdas con RSSI < sensibilidad.
  const zonasMuertas: ZonaMuerta[] = [];
  const visto = new Uint8Array(N);
  for (let k0 = 0; k0 < N; k0++) {
    if (clase[k0] !== 0 || visto[k0]) continue;
    const pila = [k0]; visto[k0] = 1;
    let n = 0, sx = 0, sy = 0;
    while (pila.length) {
      const k = pila.pop()!;
      n++; const c = centro(k); sx += c.x; sy += c.y;
      const i = k % nx, j = Math.floor(k / nx);
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const ii = i + di, jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= nx || jj >= ny) continue;
        const kk = jj * nx + ii;
        if (!visto[kk] && clase[kk] === 0) { visto[kk] = 1; pila.push(kk); }
      }
    }
    zonasMuertas.push({ celdas: n, area_m2: n * celda_m * celda_m, centroide: { x: sx / n, y: sy / n } });
  }
  zonasMuertas.sort((a, b) => b.area_m2 - a.area_m2);

  // Puntos calientes de señal fuera de la zona controlada: máximos con separación mínima de 1 m.
  const fuera = [...Array(N).keys()].filter((k) => !dentroZona[k]);
  const ordenados = fuera.sort((a, b) => rssiPeor[b] - rssiPeor[a]);
  const puntosCalientes: PuntoRF[] = [];
  const sep_px = 1 / esc;
  for (const k of ordenados) {
    if (puntosCalientes.length >= (opciones.maxPuntosCalientes ?? 5)) break;
    const c = centro(k);
    if (puntosCalientes.every((q) => Math.hypot(q.x - c.x, q.y - c.y) >= sep_px)) puntosCalientes.push(punto(k));
  }
  const gateway = puntosCalientes[0] ?? null;

  // Si fuera no se cumple el margen: repetidor dentro con margen y la menor dosis en su electrónica.
  let repetidorInterior: PuntoRF | null = null;
  if (!gateway || gateway.margen_dB < enlace.margen_dB) {
    let mejor = -1;
    for (let k = 0; k < N; k++) {
      if (!dentroZona[k] && opciones.zonaControlada) continue;
      if (clase[k] !== 2) continue;
      if (mejor < 0) { mejor = k; continue; }
      if (dosis ? dosis[k] < dosis[mejor] : rssiPeor[k] > rssiPeor[mejor]) mejor = k;
    }
    if (mejor >= 0) repetidorInterior = punto(mejor);
  }
  return { nx, ny, x0: lim.x0, y0: lim.y0, celda_px, celda_m, enlace, rssiPeor, rssiPorTx, clase, dentroZona, dosis_Gy: dosis, zonasMuertas, puntosCalientes, gateway, repetidorInterior, perdidasPared: perdidas };
}

function limitesPorOmision(paredes: readonly ParedRF[], tx: readonly TransmisorRF[], esc: number) {
  const xs = [...paredes.flatMap((w) => [w.x1, w.x2]), ...tx.map((t) => t.x)];
  const ys = [...paredes.flatMap((w) => [w.y1, w.y2]), ...tx.map((t) => t.y)];
  const m = 2 / esc;
  return { x0: Math.min(...xs) - m, y0: Math.min(...ys) - m, x1: Math.max(...xs) + m, y1: Math.max(...ys) + m };
}

/** Espesor por omisión cuando el muro no trae ninguno (supuesto visible en la tabla del diálogo). */
export const ESPESOR_SUPUESTO_MM: Record<string, number> = { concreto: 150, plomo: 2, acero: 2, ladrillo: 120, yeso: 12.7, madera: 40, vidrio: 6, vidrio_plomado: 10, agua: 10 };

/** Paredes RF a partir de las barreras del plano (capas del preset → espesor instalado → requerido → supuesto). */
export function paredesRFDesdePlano(plano: Pick<FloorPlan, 'barriers'>): ParedRF[] {
  return plano.barriers.map((b: Barrier) => {
    const base = { id: b.id, nombre: b.name || b.id, x1: b.x1, y1: b.y1, x2: b.x2, y2: b.y2 };
    if (b.shieldingLayers?.length) {
      return { ...base, origenEspesor: 'capas' as const, barrera: { capas: b.shieldingLayers.map((c) => ({ material: materialRFDeCodigo(codigoCatalogo(c.materialCode)), espesor_mm: c.thickness_mm })) } };
    }
    const codigo = codigoCatalogo(b.materialCode);
    const material = materialRFDeCodigo(codigo);
    if (b.thickness_mm && b.thickness_mm > 0) return { ...base, origenEspesor: 'instalado' as const, barrera: { capas: [{ material, espesor_mm: b.thickness_mm }] } };
    const req = typeof b.requiredThickness_mm === 'number' ? b.requiredThickness_mm : b.requiredThickness_mm?.[codigo];
    if (req && req > 0) return { ...base, origenEspesor: 'requerido' as const, barrera: { capas: [{ material, espesor_mm: req }] } };
    return { ...base, origenEspesor: 'supuesto' as const, barrera: { capas: [{ material, espesor_mm: ESPESOR_SUPUESTO_MM[material] ?? 150 }] } };
  });
}

/** Rectángulo (px) que encierra todas las paredes: zona controlada por omisión. */
export function zonaPorOmision(paredes: readonly ParedRF[]): Punto[] {
  if (!paredes.length) return [];
  const xs = paredes.flatMap((w) => [w.x1, w.x2]), ys = paredes.flatMap((w) => [w.y1, w.y2]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  return [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
}
