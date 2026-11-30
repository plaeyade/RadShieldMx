/**
 * Fuga de RF por juntas y puertas del cuarto plomado — corrección local de onda completa para el Mapa RF 3D
 * (bandera VITE_RF_JUNTAS_FDTD, apagada por omisión). Documentación: docs/RF-ONDA-COMPLETA-JUNTAS.md.
 *
 * El plomo y el acero son opacos (Schelkunoff: > 1 000 dB con 1 mm). Lo que entra a un cuarto plomado entra por
 * rendijas de puerta, traslapes de marco y pasacables. El modelo multi-pared lo resumía en un «tope de fuga»
 * (60 dB, supuesto). Aquí cada junta se trata como una fuente secundaria:
 *
 *   A_t(f) = σ_w(f)·ℓ                           (rendija o traslape de longitud ℓ; σ_w de la tabla FDTD 2D)
 *   A_t(f) = min(σ_Bethe, π a²)·10^(−A_corte/10)  (pasacables circular de radio a; guía bajo corte, analítico)
 *
 *   P_rx(q) = P_inc,iso + 10·log10(4π·A_t/λ²) + 10·log10(G(θ)) − [FSPL(d0) + 10·n·log10(r/d0)] − Σ L_otros muros
 *
 * con P_inc,iso el nivel que recibiría una antena isotrópica justo del otro lado de la junta (el mismo modelo, sin
 * contar el muro de la junta), G(θ) = 4·cos θ el patrón de una abertura en un plano conductor (integra 1 en el
 * hemisferio) y r la distancia de la junta a la celda. Las juntas largas se parten en tramos de ≤ 0.25 m y la
 * potencia se suma de forma incoherente: cerca de una rendija larga el campo decae como una fuente lineal.
 *
 * σ_w(f) es el «ancho de transmisión por metro de junta»: la potencia que pasa por un metro de junta es la que cae
 * sobre una franja de σ_w de ancho. Sale de `herramientas/rf_onda_completa/fdtd_juntas.py` (Yee 2D + CPML,
 * incidencia normal, conductor perfecto, promedio de las dos polarizaciones y en ±5 % de f) y se guarda en
 * src/data/rf/fugaJuntasFDTD.json. Fuera del rango de la tabla se recorta al borde y se marca «extrapolado».
 */
import tablaFDTD from '@/data/rf/fugaJuntasFDTD.json';
import { C0 } from './materialesRF';
import type { Punto } from './mapaRF';
import type { Campo3D, EvaluadorNivel3D, ParedRF3D } from './campoRF3D';

export type TipoJunta = 'rendija' | 'traslape' | 'pasacables';

export interface JuntaRF {
  id: string;
  nombre: string;
  /** Muro que contiene la junta (id del plano). */
  paredId: string;
  tipo: TipoJunta;
  /** Posición a lo largo del muro, desde (x1, y1), en m: inicio y fin (iguales en una junta vertical o un pasacables). */
  a_m: number;
  b_m: number;
  /** Altura de inicio y fin (m) (iguales en una junta horizontal o un pasacables). */
  z0_m: number;
  z1_m: number;
  /** Ancho de la rendija o separación entre láminas (mm). */
  gap_mm: number;
  /** Rendija: profundidad del canal (mm), p. ej. el canto de la puerta. */
  prof_mm?: number;
  /** Traslape: longitud del recorrido entre la lámina de la puerta y la del marco (mm). */
  traslape_mm?: number;
  /** Pasacables: diámetro (mm) y largo del tubo (mm, el espesor del muro). */
  diametro_mm?: number;
  largo_mm?: number;
  /** Pasacables con un conductor que lo atraviesa sin filtro ni aterrizar: modo TEM (coaxial), sin corte. */
  conCable?: boolean;
}

interface CasoTabla {
  clave: string; tipo: string; gap_mm: number; prof_mm: number; traslape_mm: number;
  sigma_te_m: number[]; sigma_tm_m: number[];
}
interface TablaFDTD { version: number; generado: string; herramienta: string; f_GHz: number[]; casos: CasoTabla[] }

export const TABLA_JUNTAS = tablaFDTD as unknown as TablaFDTD;

export interface SigmaJunta {
  /** Área de transmisión equivalente de la junta completa (m²). */
  area_m2: number;
  /** Rendija/traslape: σ_w por metro (m), promedio de polarizaciones. Pasacables: NaN. */
  sigmaPorMetro_m: number;
  te_m: number; tm_m: number;
  origen: 'fdtd' | 'analitico';
  extrapolado: boolean;
  /** Pérdida de un muro de 1 m² que sólo tuviera esta junta (dB), para comparar con el tope de fuga. */
  perdidaPorM2_dB: number;
}

const log = Math.log10;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Interpola log10(σ) en una rejilla creciente xs (en escala log de x si `enLog`). Recorta al borde. */
function interp1(xs: readonly number[], ys: readonly number[], x: number, enLog = true): { v: number; fuera: boolean } {
  const n = xs.length;
  if (n === 1) return { v: ys[0], fuera: x !== xs[0] };
  const fuera = x < xs[0] - 1e-9 || x > xs[n - 1] + 1e-9;
  const xc = Math.min(xs[n - 1], Math.max(xs[0], x));
  let k = 0;
  while (k < n - 2 && xs[k + 1] < xc) k++;
  const X = (v: number) => (enLog ? Math.log(v) : v);
  const t = (X(xc) - X(xs[k])) / (X(xs[k + 1]) - X(xs[k]) || 1);
  return { v: lerp(ys[k], ys[k + 1], t), fuera };
}

const unicos = (v: number[]) => [...new Set(v)].sort((a, b) => a - b);

/** σ_w (m) por polarización de una rendija o traslape, interpolado en f (lineal), gap y profundidad/traslape (log-log). */
export function sigmaTabla(tipo: 'rendija' | 'traslape', gap_mm: number, param_mm: number, f_GHz: number, tabla: TablaFDTD = TABLA_JUNTAS): { te: number; tm: number; extrapolado: boolean } {
  const casos = tabla.casos.filter((c) => c.tipo === tipo);
  if (!casos.length) throw new Error(`La tabla FDTD no tiene casos de tipo «${tipo}»`);
  const par = (c: CasoTabla) => (tipo === 'rendija' ? c.prof_mm : c.traslape_mm);
  const params = unicos(casos.map(par));
  const gaps = unicos(casos.map((c) => c.gap_mm));
  let extrapolado = false;
  const enF = (c: CasoTabla, pol: 'te' | 'tm') => {
    const ys = (pol === 'te' ? c.sigma_te_m : c.sigma_tm_m).map((v) => log(Math.max(v, 1e-30)));
    const r = interp1(tabla.f_GHz, ys, f_GHz, false);
    if (r.fuera) extrapolado = true;
    return r.v;
  };
  const enGap = (p: number, pol: 'te' | 'tm') => {
    const fila = gaps.map((g) => casos.find((c) => c.gap_mm === g && par(c) === p)).filter((c): c is CasoTabla => !!c);
    const r = interp1(fila.map((c) => c.gap_mm), fila.map((c) => enF(c, pol)), gap_mm);
    if (r.fuera) extrapolado = true;
    return r.v;
  };
  const res = (pol: 'te' | 'tm') => {
    const r = interp1(params, params.map((p) => enGap(p, pol)), param_mm);
    if (r.fuera) extrapolado = true;
    return 10 ** r.v;
  };
  return { te: res('te'), tm: res('tm'), extrapolado };
}

/**
 * Pasacables circular (analítico, no FDTD): agujero pequeño de Bethe (σ = 64 k⁴a⁶ / 27π, incidencia normal) por la
 * atenuación de la guía circular bajo corte (TE11, λc = 1.706·d): A = 8.686·L·(2π/λc)·√(1 − (f/fc)²) dB.
 * Con un cable que lo atraviesa (modo TEM, sin corte) se toma el área geométrica π a² (conservador).
 */
export function areaPasacables_m2(diametro_mm: number, largo_mm: number, f_GHz: number, conCable = false): number {
  const a = diametro_mm / 2000, L = largo_mm / 1000;
  const geom = Math.PI * a * a;
  if (conCable) return geom;
  const k = (2 * Math.PI * f_GHz * 1e9) / C0;
  const bethe = Math.min(geom, (64 / (27 * Math.PI)) * k ** 4 * a ** 6);
  const lc = 1.706 * diametro_mm / 1000, fc = C0 / lc;
  const f = f_GHz * 1e9;
  const att = f < fc ? 8.686 * L * ((2 * Math.PI) / lc) * Math.sqrt(1 - (f / fc) ** 2) : 0;
  return bethe * 10 ** (-att / 10);
}

export const largoJunta_m = (j: JuntaRF) => Math.hypot(j.b_m - j.a_m, j.z1_m - j.z0_m);

/** Área de transmisión equivalente de una junta (m²) y su σ_w. */
export function sigmaJunta(j: JuntaRF, f_GHz: number, tabla: TablaFDTD = TABLA_JUNTAS): SigmaJunta {
  if (j.tipo === 'pasacables') {
    const area = areaPasacables_m2(j.diametro_mm ?? 50, j.largo_mm ?? 150, f_GHz, j.conCable);
    return { area_m2: area, sigmaPorMetro_m: Number.NaN, te_m: Number.NaN, tm_m: Number.NaN, origen: 'analitico', extrapolado: false, perdidaPorM2_dB: -10 * log(Math.max(area, 1e-30)) };
  }
  const p = j.tipo === 'rendija' ? (j.prof_mm ?? 50) : (j.traslape_mm ?? 25);
  const s = sigmaTabla(j.tipo, j.gap_mm, p, f_GHz, tabla);
  const prom = 0.5 * (s.te + s.tm);
  const area = prom * largoJunta_m(j);
  return { area_m2: area, sigmaPorMetro_m: prom, te_m: s.te, tm_m: s.tm, origen: 'fdtd', extrapolado: s.extrapolado, perdidaPorM2_dB: -10 * log(Math.max(area, 1e-30)) };
}

/**
 * Pérdida equivalente (dB) de un muro de área A por sus juntas: L = −10·log10(Σ A_t / A). Es lo que valdría el
 * «tope de fuga» de ese muro si toda la fuga se repartiera en su área (comparable con los 60 dB supuestos).
 */
export function perdidaEquivalenteMuro_dB(juntas: readonly JuntaRF[], areaMuro_m2: number, f_GHz: number, tabla: TablaFDTD = TABLA_JUNTAS): number {
  const A = juntas.reduce((s, j) => s + sigmaJunta(j, f_GHz, tabla).area_m2, 0);
  return A > 0 ? -10 * log(A / Math.max(areaMuro_m2, 1e-6)) : Number.POSITIVE_INFINITY;
}

export interface TramoJunta { juntaId: string; p: Punto & { z: number }; area_m2: number; normal: Punto; paredId: string }

/** Parte las juntas en tramos de ≤ `paso_m` (px en planta, z en m) con su normal en planta (unitaria). */
export function tramosDeJuntas(juntas: readonly JuntaRF[], paredes: readonly ParedRF3D[], esc_m_px: number, f_GHz: number, paso_m = 0.25, tabla: TablaFDTD = TABLA_JUNTAS): TramoJunta[] {
  const out: TramoJunta[] = [];
  for (const j of juntas) {
    const w = paredes.find((p) => p.id === j.paredId);
    if (!w) continue;
    const L_px = Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
    if (!(L_px > 0)) continue;
    const ux = (w.x2 - w.x1) / L_px, uy = (w.y2 - w.y1) / L_px;
    const normal = { x: -uy, y: ux };
    const s = sigmaJunta(j, f_GHz, tabla);
    const largo = largoJunta_m(j);
    const n = j.tipo === 'pasacables' ? 1 : Math.max(1, Math.ceil(largo / paso_m));
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      const a = lerp(j.a_m, j.b_m, t) / esc_m_px;
      out.push({
        juntaId: j.id, paredId: j.paredId, normal, area_m2: s.area_m2 / n,
        p: { x: w.x1 + ux * a, y: w.y1 + uy * a, z: lerp(j.z0_m, j.z1_m, t) },
      });
    }
  }
  return out;
}

export interface ResultadoJuntas {
  /** Nivel con la fuga por juntas sumada en potencia (dBm), mismo índice que campo.nivel. */
  nivel: Float32Array;
  /** Aporte de las juntas solas (dBm). */
  soloJuntas: Float32Array;
  /** Celdas donde las juntas suben el nivel ≥ 3 dB. */
  celdasCorregidas: number;
  /** Nivel incidente (dBm, isotrópico) del lado que ilumina cada junta. */
  incidente: Record<string, number>;
}

/**
 * Suma al campo multi-pared la fuga por juntas. `ev` debe ser el evaluador del mismo servicio y opciones que el campo
 * (crearEvaluadorNivel3D). La potencia de cada tramo sale hacia el lado opuesto al que la ilumina.
 */
export function aplicarJuntas(campo: Campo3D, ev: EvaluadorNivel3D, juntas: readonly JuntaRF[], paredes: readonly ParedRF3D[], tabla: TablaFDTD = TABLA_JUNTAS): ResultadoJuntas {
  const esc = ev.escala_m_px;
  const lambda = C0 / (ev.f_GHz * 1e9);
  const tramos = tramosDeJuntas(juntas, paredes, esc, ev.f_GHz, 0.25, tabla);
  const sep_px = 0.03 / esc;
  // Por tramo y lado (+1 / −1 de la normal): potencia re-radiada (dBm, referida a 1 m con G = 1) = P_iso + 10·log10(4πA/λ²).
  const fuentes = tramos.flatMap((t) => [1, -1].map((s) => {
    const pin = ev.nivelSinCuerpo({ x: t.p.x + s * t.normal.x * sep_px, y: t.p.y + s * t.normal.y * sep_px, z: t.p.z }, t.paredId);
    return { t, lado: s, pin, prad: pin - ev.grx_dBi + 10 * log((4 * Math.PI * t.area_m2) / (lambda * lambda)) };
  })).filter((f) => Number.isFinite(f.prad));
  const incidente: Record<string, number> = {};
  for (const f of fuentes) incidente[f.t.juntaId] = Math.max(incidente[f.t.juntaId] ?? Number.NEGATIVE_INFINITY, f.pin);
  const N = campo.nivel.length;
  const soloJuntas = new Float32Array(N).fill(Number.NEGATIVE_INFINITY);
  const nivel = new Float32Array(N);
  let corregidas = 0;
  for (let iz = 0; iz < campo.nz; iz++) for (let j = 0; j < campo.ny; j++) for (let i = 0; i < campo.nx; i++) {
    const k = (iz * campo.ny + j) * campo.nx + i;
    const q = { x: campo.x0 + (i + 0.5) * campo.celda_px, y: campo.y0 + (j + 0.5) * campo.celda_px, z: campo.alturas_m[iz] };
    let sum = 0;
    for (const f of fuentes) {
      const { t } = f;
      const dn = ((q.x - t.p.x) * t.normal.x + (q.y - t.p.y) * t.normal.y) * esc; // m, con signo
      if (dn * f.lado >= 0) continue; // la celda está del lado que ilumina: la junta no le aporta
      const r = Math.max(Math.hypot((q.x - t.p.x) * esc, (q.y - t.p.y) * esc, q.z - t.p.z), 0.1);
      const G = Math.max(4 * Math.abs(dn) / r, 0.05);
      const PL = ev.fspl0_dB + 10 * ev.n * log(r / ev.d0_m);
      const v = f.prad + 10 * log(G) - PL - ev.obstaculos(t.p, q, t.paredId) + ev.grx_dBi - ev.cuerpo_dB;
      sum += 10 ** (v / 10);
    }
    const base = campo.nivel[k];
    soloJuntas[k] = sum > 0 ? 10 * log(sum) : Number.NEGATIVE_INFINITY;
    const tot = (Number.isFinite(base) ? 10 ** (base / 10) : 0) + sum;
    nivel[k] = tot > 0 ? 10 * log(tot) : base;
    if (nivel[k] - base >= 3) corregidas++;
  }
  return { nivel, soloJuntas, celdasCorregidas: corregidas, incidente };
}

/**
 * Juntas de ejemplo del cuarto plomado de I-131 (ejemploCuartoI131.ts, SINTÉTICO): puerta de 1.0 × 2.1 m en el muro
 * sur (pasillo) con traslape de 25 mm y gap de 3 mm en jambas y cabezal, umbral sin plomo con rendija de 8 mm, y un
 * pasacables de 50 mm en el muro este. Son supuestos editables, no medidas.
 */
export function juntasEjemploCuartoI131(): JuntaRF[] {
  return [
    { id: 'puerta-jamba-izq', nombre: 'Puerta: jamba izquierda', paredId: 'i131-sur', tipo: 'traslape', a_m: 2.6, b_m: 2.6, z0_m: 0, z1_m: 2.1, gap_mm: 3, traslape_mm: 25 },
    { id: 'puerta-jamba-der', nombre: 'Puerta: jamba derecha', paredId: 'i131-sur', tipo: 'traslape', a_m: 3.6, b_m: 3.6, z0_m: 0, z1_m: 2.1, gap_mm: 3, traslape_mm: 25 },
    { id: 'puerta-cabezal', nombre: 'Puerta: cabezal', paredId: 'i131-sur', tipo: 'traslape', a_m: 2.6, b_m: 3.6, z0_m: 2.1, z1_m: 2.1, gap_mm: 3, traslape_mm: 25 },
    { id: 'puerta-umbral', nombre: 'Puerta: umbral sin plomo', paredId: 'i131-sur', tipo: 'rendija', a_m: 2.6, b_m: 3.6, z0_m: 0.02, z1_m: 0.02, gap_mm: 8, prof_mm: 50 },
    { id: 'pasacables-este', nombre: 'Pasacables (tubo 50 mm, sin cable)', paredId: 'i131-este', tipo: 'pasacables', a_m: 1.0, b_m: 1.0, z0_m: 2.6, z1_m: 2.6, gap_mm: 0, diametro_mm: 50, largo_mm: 160 },
  ];
}
