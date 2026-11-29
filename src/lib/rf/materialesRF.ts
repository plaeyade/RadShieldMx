/**
 * Mapa RF (Bluetooth LE, 2.4 GHz) — pérdidas de penetración por material. Bandera VITE_MAPA_RF (apagada).
 * Documentación y fuentes: docs/MAPA-RF.md.
 *
 * Dieléctricos (concreto, ladrillo, yeso, madera, vidrio, vidrio plomado, agua): permitividad compleja
 *   η = η' − j·17.98·σ/f  (f en GHz, σ en S/m), con η' = a·f^b y σ = c·f^d de ITU-R P.2040-3, Tabla 3,
 * y transmisión de una lámina (o varias) a incidencia normal por matriz característica (coherente: incluye
 * reflexiones en las caras, no sólo la absorción).
 *
 * Conductores (plomo, acero): Schelkunoff, absorción A = 8.686·t/δ más reflexión R = 20·log10(Z0 / 4|Zs|).
 * Con 1 mm de plomo A ≈ 1 850 dB: la lámina es opaca y lo que pasa en la práctica pasa por juntas, marcos,
 * cajas eléctricas y rendijas de puertas. Esa fuga NO es una propiedad del material: es el parámetro
 * `topeFugaConductor_dB` (60 dB por omisión, supuesto conservador que hay que medir in situ).
 *
 * Varilla (concreto armado): rejilla inductiva de hilos (Marcuvitz, Waveguide Handbook, 1951, §5.20),
 *   X/Z0 = (s/λ)·ln(s / 2πa),  |T|² = 4X²/(1 + 4X²),  válida para a ≪ s < λ (λ = 12.3 cm a 2.44 GHz).
 *
 * Nada de este módulo depende de la radiación del paciente: la gamma de I-131 no cambia la permitividad de los
 * muros ni ioniza el aire lo bastante para afectar 2.4 GHz (ver `radiacionYSenal.ts`).
 */

export const C0 = 299_792_458; // m/s
export const Z0 = 376.730313668; // Ω, impedancia del vacío
const MU0 = 4e-7 * Math.PI;

/** Frecuencia central de BLE (canales 2402–2480 MHz). */
export const F_BLE_GHZ = 2.44;

// ── Números complejos mínimos ──────────────────────────────────────────────────────────────────────────────
export interface Cx { re: number; im: number }
const cx = (re: number, im = 0): Cx => ({ re, im });
const add = (a: Cx, b: Cx): Cx => cx(a.re + b.re, a.im + b.im);
const mul = (a: Cx, b: Cx): Cx => cx(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re);
const div = (a: Cx, b: Cx): Cx => {
  const d = b.re * b.re + b.im * b.im;
  return cx((a.re * b.re + a.im * b.im) / d, (a.im * b.re - a.re * b.im) / d);
};
const abs = (a: Cx) => Math.hypot(a.re, a.im);
/** Raíz principal (parte real ≥ 0). */
function sqrtC(a: Cx): Cx {
  const r = abs(a);
  const re = Math.sqrt((r + a.re) / 2);
  const im = Math.sign(a.im || 1) * Math.sqrt(Math.max(0, (r - a.re) / 2));
  return cx(re, im);
}
const cosC = (a: Cx): Cx => cx(Math.cos(a.re) * Math.cosh(a.im), -Math.sin(a.re) * Math.sinh(a.im));
const sinC = (a: Cx): Cx => cx(Math.sin(a.re) * Math.cosh(a.im), Math.cos(a.re) * Math.sinh(a.im));
const J = cx(0, 1);

// ── Catálogo ───────────────────────────────────────────────────────────────────────────────────────────────
export type ClaseRF = 'dielectrico' | 'conductor';

export interface MaterialRF {
  id: string;
  nombre: string;
  clase: ClaseRF;
  /** Dieléctrico: η' = a·f^b, σ = c·f^d (f en GHz). */
  a?: number; b?: number; c?: number; d?: number;
  /** Dieléctrico con permitividad compleja medida a 2.45 GHz (agua): η' − jη''. */
  etaPrima?: number; etaSegunda?: number;
  /** Conductor: σ (S/m). */
  sigma_S_m?: number;
  fuente: string;
  /** Lo que el dato NO cubre (supuestos del modelo). */
  supuesto?: string;
}

export const MATERIALES_RF: Readonly<Record<string, MaterialRF>> = {
  concreto: { id: 'concreto', nombre: 'Concreto', clase: 'dielectrico', a: 5.24, b: 0, c: 0.0462, d: 0.7822, fuente: 'ITU-R P.2040-3 (2023), Tabla 3' },
  ladrillo: { id: 'ladrillo', nombre: 'Ladrillo', clase: 'dielectrico', a: 3.91, b: 0, c: 0.0238, d: 0.16, fuente: 'ITU-R P.2040-3 (2023), Tabla 3' },
  yeso: { id: 'yeso', nombre: 'Tablaroca (yeso)', clase: 'dielectrico', a: 2.73, b: 0, c: 0.0085, d: 0.9395, fuente: 'ITU-R P.2040-3 (2023), Tabla 3' },
  madera: { id: 'madera', nombre: 'Madera', clase: 'dielectrico', a: 1.99, b: 0, c: 0.0047, d: 1.0718, fuente: 'ITU-R P.2040-3 (2023), Tabla 3' },
  vidrio: { id: 'vidrio', nombre: 'Vidrio', clase: 'dielectrico', a: 6.31, b: 0, c: 0.0036, d: 1.3394, fuente: 'ITU-R P.2040-3 (2023), Tabla 3' },
  vidrio_plomado: {
    id: 'vidrio_plomado', nombre: 'Vidrio plomado', clase: 'dielectrico', a: 9.5, b: 0, c: 0.0036, d: 1.3394,
    fuente: "η' = 9.5 (SCHOTT 8531, ficha de Matmatch «Lead glass», 20 °C); σ de vidrio de ITU-R P.2040-3",
    supuesto: 'La conductividad a 2.4 GHz del vidrio plomado no está publicada en la fuente: se usa la del vidrio común. Es un dieléctrico, no un metal: casi transparente a RF.',
  },
  agua: {
    id: 'agua', nombre: 'Agua (excretas, fluidos)', clase: 'dielectrico', etaPrima: 78, etaSegunda: 12,
    fuente: "η' = 78, η'' = 12 a 2.45 GHz y 25 °C (M. Chaplin, «Water and microwaves», LSBU; profundidad de penetración 1.4 cm)",
  },
  plomo: {
    id: 'plomo', nombre: 'Plomo (lámina)', clase: 'conductor', sigma_S_m: 4.8e6,
    fuente: 'σ(Pb) ≈ 4.8·10⁶ S/m (resistividad 208 nΩ·m a 20 °C, CRC Handbook); Schelkunoff',
    supuesto: 'Opaco; la transmisión real va por juntas y rendijas (tope de fuga configurable).',
  },
  acero: {
    id: 'acero', nombre: 'Acero / metal', clase: 'conductor', sigma_S_m: 1e7,
    fuente: 'ITU-R P.2040-3 (2023), Tabla 3 («Metal», σ = 10⁷ S/m); Schelkunoff',
    supuesto: 'Opaco; la transmisión real va por juntas y rendijas (tope de fuga configurable).',
  },
};

/** Permitividad relativa compleja η = η' − jη'' a la frecuencia f (GHz). */
export function permitividadCompleja(m: MaterialRF, f_GHz = F_BLE_GHZ): Cx {
  if (m.etaPrima != null) return cx(m.etaPrima, -(m.etaSegunda ?? 0));
  const etaP = (m.a ?? 1) * f_GHz ** (m.b ?? 0);
  const sigma = (m.c ?? 0) * f_GHz ** (m.d ?? 0);
  return cx(etaP, -17.98 * sigma / f_GHz);
}

/** Atenuación interna del material (dB/m), sin reflexiones: 8.686·k0·Im(√η). */
export function atenuacionInterna_dB_m(m: MaterialRF, f_GHz = F_BLE_GHZ): number {
  if (m.clase === 'conductor') return 8.686 / profundidadPiel_m(m.sigma_S_m!, f_GHz);
  const k0 = (2 * Math.PI * f_GHz * 1e9) / C0;
  return 8.686 * k0 * Math.abs(sqrtC(permitividadCompleja(m, f_GHz)).im);
}

/** Profundidad de piel δ = 1/√(π f μ0 σ) (m). */
export function profundidadPiel_m(sigma_S_m: number, f_GHz = F_BLE_GHZ): number {
  return 1 / Math.sqrt(Math.PI * f_GHz * 1e9 * MU0 * sigma_S_m);
}

export interface CapaRF { material: string; espesor_mm: number }

/**
 * Pérdida de transmisión (dB) de una pila de capas dieléctricas a incidencia normal, aire a ambos lados.
 * Matriz característica de cada capa [[cos δ, j·sin δ/n], [j·n·sin δ, cos δ]], δ = k0·n·t; t = 2/(B + C).
 */
export function perdidaDielectricos_dB(capas: readonly CapaRF[], f_GHz = F_BLE_GHZ): number {
  const k0 = (2 * Math.PI * f_GHz * 1e9) / C0;
  let m11 = cx(1), m12 = cx(0), m21 = cx(0), m22 = cx(1);
  for (const capa of capas) {
    const mat = MATERIALES_RF[capa.material];
    if (!mat || mat.clase !== 'dielectrico' || !(capa.espesor_mm > 0)) continue;
    const etaC = permitividadCompleja(mat, f_GHz);
    // Convención e^{jωt}: n = n' − jκ, κ ≥ 0.
    const r = sqrtC(etaC);
    const n = cx(r.re, -Math.abs(r.im));
    const delta = mul(cx(k0 * capa.espesor_mm / 1000), n);
    const c = cosC(delta), s = sinC(delta);
    const a11 = c, a12 = div(mul(J, s), n), a21 = mul(mul(J, n), s), a22 = c;
    const n11 = add(mul(m11, a11), mul(m12, a21));
    const n12 = add(mul(m11, a12), mul(m12, a22));
    const n21 = add(mul(m21, a11), mul(m22, a21));
    const n22 = add(mul(m21, a12), mul(m22, a22));
    m11 = n11; m12 = n12; m21 = n21; m22 = n22;
  }
  const B = add(m11, m12), C = add(m21, m22);
  const t = div(cx(2), add(B, C));
  return -20 * Math.log10(abs(t));
}

/** Blindaje de una lámina conductora (Schelkunoff, onda plana): absorción + reflexión (dB). */
export function perdidaConductor_dB(sigma_S_m: number, espesor_mm: number, f_GHz = F_BLE_GHZ): { absorcion_dB: number; reflexion_dB: number; total_dB: number } {
  const delta = profundidadPiel_m(sigma_S_m, f_GHz);
  const absorcion_dB = 8.686 * (espesor_mm / 1000) / delta;
  const zs = Math.sqrt((2 * Math.PI * f_GHz * 1e9 * MU0) / sigma_S_m); // |Zs| de un buen conductor
  const reflexion_dB = 20 * Math.log10(Z0 / (4 * zs));
  return { absorcion_dB, reflexion_dB, total_dB: absorcion_dB + reflexion_dB };
}

/** Rejilla de varilla (Marcuvitz §5.20): pérdida (dB) para separación s y diámetro de varilla. 0 si s ≥ λ. */
export function perdidaRejillaVarilla_dB(separacion_mm: number, diametro_mm: number, f_GHz = F_BLE_GHZ): number {
  const lambda_mm = (C0 / (f_GHz * 1e9)) * 1000;
  const s = separacion_mm, a = diametro_mm / 2;
  if (!(s > 0) || !(a > 0) || s >= lambda_mm || 2 * Math.PI * a >= s) return s >= lambda_mm ? 0 : Number.POSITIVE_INFINITY;
  const X = (s / lambda_mm) * Math.log(s / (2 * Math.PI * a));
  const T2 = (4 * X * X) / (1 + 4 * X * X);
  return -10 * Math.log10(T2);
}

export interface BarreraRF {
  capas: CapaRF[];
  /** Malla de varilla dentro del concreto (opcional). */
  varilla?: { separacion_mm: number; diametro_mm: number };
}

export interface OpcionesPerdida {
  f_GHz?: number;
  /** Tope de la pérdida cuando hay una capa conductora: fuga por juntas, marcos y rendijas (supuesto, medir). */
  topeFugaConductor_dB?: number;
}

export const TOPE_FUGA_CONDUCTOR_DB = 60;

export interface DesglosePerdida {
  total_dB: number;
  dielectricos_dB: number;
  varilla_dB: number;
  /** Pérdida intrínseca de las capas conductoras, antes del tope de fuga. */
  conductorIntrinseco_dB: number;
  limitadaPorFuga: boolean;
}

/** Pérdida de penetración (dB) de una barrera a 2.4 GHz con su desglose. */
export function perdidaBarreraRF(barrera: BarreraRF, opciones: OpcionesPerdida = {}): DesglosePerdida {
  const f = opciones.f_GHz ?? F_BLE_GHZ;
  const tope = opciones.topeFugaConductor_dB ?? TOPE_FUGA_CONDUCTOR_DB;
  const dielectricos_dB = perdidaDielectricos_dB(barrera.capas, f);
  let conductorIntrinseco_dB = 0;
  let hayConductor = false;
  for (const capa of barrera.capas) {
    const mat = MATERIALES_RF[capa.material];
    if (mat?.clase === 'conductor' && capa.espesor_mm > 0) {
      hayConductor = true;
      conductorIntrinseco_dB += perdidaConductor_dB(mat.sigma_S_m!, capa.espesor_mm, f).total_dB;
    }
  }
  const varilla_dB = barrera.varilla ? perdidaRejillaVarilla_dB(barrera.varilla.separacion_mm, barrera.varilla.diametro_mm, f) : 0;
  let total = dielectricos_dB + varilla_dB + conductorIntrinseco_dB;
  let limitadaPorFuga = false;
  if ((hayConductor || !Number.isFinite(varilla_dB)) && total > tope) {
    total = Math.max(tope, dielectricos_dB);
    limitadaPorFuga = true;
  }
  return { total_dB: total, dielectricos_dB, varilla_dB, conductorIntrinseco_dB, limitadaPorFuga };
}

/**
 * Pérdida por el cuerpo del paciente (dB). IEEE 802.15-08-0434 (Kang et al., 2008): mediana 5–17 dB a 2.4 GHz según
 * distancia y orientación (peor caso 5σ: 34 dB). 10 dB por omisión para un dispositivo en la muñeca o el pecho.
 */
export const PERDIDA_CUERPO_DB = { omision: 10, medianaMin: 5, medianaMax: 17, peor5Sigma: 34 } as const;

/** Código de material de RadShield (catálogo de blindaje) → material RF. */
export function materialRFDeCodigo(codigo: string | undefined): string {
  const c = (codigo ?? '').toUpperCase();
  if (c === 'PB' || c.startsWith('LEAD') || c === 'PLOMO') return c === 'LEADGLASS' ? 'vidrio_plomado' : 'plomo';
  if (c === 'LEADGLASS' || c === 'VIDRIO_PLOMO') return 'vidrio_plomado';
  if (c === 'STEEL' || c === 'ACERO' || c === 'TUNGSTEN' || c === 'IRON') return 'acero';
  if (c.startsWith('CONCRETE') || c === 'CONCRETO' || c.startsWith('BARITE')) return 'concreto';
  if (c === 'BRICK' || c === 'LADRILLO') return 'ladrillo';
  if (c === 'GYPSUM' || c === 'YESO') return 'yeso';
  if (c === 'WOOD' || c === 'MADERA') return 'madera';
  if (c === 'GLASS' || c === 'VIDRIO') return 'vidrio';
  if (c === 'WATER' || c === 'AGUA') return 'agua';
  return 'concreto';
}
