/**
 * Electrónica en el cuarto de I-131: dosis total ionizante (TID) acumulada en cada equipo y su conectividad RF
 * (bandera VITE_ELECTRONICA_TID_3D, apagada por omisión). Documentación: docs/ELECTRONICA-TID-3D.md.
 *
 * Dosis en el punto p de un equipo (fuente puntual, paciente con I-131):
 *
 *   Ḋ0(p)      = Γ · A0 · f_cuerpo · T_blindaje(p) / d(p)²                      (µGy/h, kerma en aire)
 *   D_paciente = Ḋ0 · (T_ef / ln 2) · (1 − e^{−ln2 · t_estancia / T_ef})         (decaimiento físico + biológico)
 *   D_año      = D_paciente · pacientes/año · (μen/ρ)_Si / (μen/ρ)_aire           (Gy(Si)/año; el cociente ≈ 1.00 a 364 keV)
 *
 * con 1/T_ef = 1/T_físico + 1/T_biológico. T_blindaje sale del motor de dosis existente (`doseFieldEngine`): es el
 * cociente kerma con barreras / kerma sin barreras que da `dosisEnPunto` para una fuente de radioyodoterapia en la
 * planta (los muros, sus capas y materiales). Así el plomo del cuarto atenúa igual que en el cálculo de blindaje.
 *
 * Es un cálculo de orden de magnitud para decidir dónde poner un equipo: no sustituye a un dosímetro (TLD/OSL) en el
 * propio equipo ni a la ficha de dureza a radiación del fabricante (que casi nunca existe para equipo comercial).
 */
import type { Barrier, RadiationSource } from '@/types/radshield';
import { MODALITIES } from '@/types/radshield';
import { dosisEnPunto } from '@/lib/doseFieldEngine';
import { GAMMA_I131_UGY_M2_MBQ_H, T12_FISICO_I131_H } from './radiacionYSenal';

// ───────────────────────────── Susceptibilidad por familia de componentes ─────────────────────────────

export type ClaseComponente = 'sensorImagen' | 'flash' | 'mosfetBipolar' | 'fpgaMcu' | 'lcd' | 'bateria';

export interface UmbralComponente {
  clase: ClaseComponente;
  nombre: string;
  /** Primera degradación medible en electrónica comercial (Gy(Si)). */
  inicio_Gy: number;
  /** Falla funcional típica (Gy(Si)). */
  falla_Gy: number;
  efecto: string;
  fuente: string;
}

/**
 * Umbrales de orden de magnitud para electrónica comercial (COTS) con gamma de baja tasa. Son el extremo bajo de los
 * rangos publicados (criterio conservador de este modelo, no normas): ver docs/ELECTRONICA-TID-3D.md §2.
 */
export const UMBRALES_COMPONENTE: Readonly<Record<ClaseComponente, UmbralComponente>> = {
  sensorImagen: {
    clase: 'sensorImagen', nombre: 'Sensor de imagen CMOS/CCD', inicio_Gy: 10, falla_Gy: 100,
    efecto: 'corriente oscura y píxeles calientes (degradación gradual); puntos blancos transitorios mientras hay paciente',
    fuente: 'Goiffon et al., IEEE TNS 2012',
  },
  flash: {
    clase: 'flash', nombre: 'Memoria flash / EEPROM', inicio_Gy: 50, falla_Gy: 100,
    efecto: 'errores de bit; falla la bomba de carga (escribir/borrar falla antes que leer)',
    fuente: 'Gerardin et al., IEEE TNS 60(3) 2013',
  },
  mosfetBipolar: {
    clase: 'mosfetBipolar', nombre: 'MOSFET de potencia, reguladores y bipolares lineales', inicio_Gy: 100, falla_Gy: 500,
    efecto: 'corrimiento de V_th y fugas; caída de ganancia en bipolares, peor a tasa baja (ELDRS)',
    fuente: 'Oldham & McLean, IEEE TNS 50(3) 2003; NASA NEPP (ELDRS)',
  },
  fpgaMcu: {
    clase: 'fpgaMcu', nombre: 'Microcontrolador / FPGA COTS', inicio_Gy: 200, falla_Gy: 1000,
    efecto: 'aumento de la corriente de reposo y fugas; primeras fallas de MCU COTS desde 20 krad(Si)',
    fuente: 'INL/OSTI 1238384; Barnaby, IEEE TNS 53(6) 2006',
  },
  lcd: {
    clase: 'lcd', nombre: 'Pantalla LCD / vidrio', inicio_Gy: 100, falla_Gy: 1000,
    efecto: 'oscurecimiento del vidrio (centros de color)',
    fuente: 'opinión de expertos (orden de magnitud)',
  },
  bateria: {
    clase: 'bateria', nombre: 'Batería de litio', inicio_Gy: 1000, falla_Gy: 10000,
    efecto: 'prácticamente inmune a estas dosis (el electrolito se degrada en kGy–MGy)',
    fuente: 'opinión de expertos (orden de magnitud)',
  },
};

// ───────────────────────────── Equipos electrónicos del cuarto ─────────────────────────────

export type FormaEquipo = 'monitor' | 'camara' | 'bomba' | 'pulsera' | 'gateway' | 'router' | 'oximetro' | 'tv';

export interface EquipoElectronico {
  id: string;
  nombre: string;
  forma: FormaEquipo;
  /** Familias de componentes que contiene; la más sensible manda en el semáforo. */
  componentes: ClaseComponente[];
  /** Servicio RF (id de SERVICIOS_RF) por el que se conecta. */
  servicioRF: string;
  /**
   * Posición por omisión respecto al paciente (m: +x este, +y sur del plano) y altura sobre el piso (m). Con
   * `enEmisorDe`, el desplazamiento es respecto a ese emisor y la altura es la del emisor.
   */
  dx_m: number; dy_m: number; z_m: number;
  /** Si es un emisor del mapa RF, su posición sale del emisor de ese servicio (p. ej. el AP del pasillo). */
  enEmisorDe?: string;
  /** Tamaño (ancho × alto × fondo, m) de la primitiva que lo representa. */
  tam_m: [number, number, number];
  /**
   * Dónde pasa el año: `cuarto` = permanece dentro de la habitación todo el tiempo (recibe la dosis de cada paciente);
   * `paciente` = va puesto en el paciente (se cambia o se lava entre pacientes); `pasillo` = infraestructura fija fuera.
   */
  ubicacion: 'cuarto' | 'paciente' | 'pasillo';
}

/** Equipos por omisión del cuarto de hospitalización con I-131 (posiciones típicas, editables en el diálogo). */
export const EQUIPOS_CUARTO_I131: readonly EquipoElectronico[] = [
  { id: 'monitor', nombre: 'Monitor de signos vitales', forma: 'monitor', componentes: ['flash', 'fpgaMcu', 'mosfetBipolar', 'lcd', 'bateria'], servicioRF: 'wmts608', dx_m: -0.9, dy_m: -0.6, z_m: 1.5, tam_m: [0.32, 0.26, 0.12], ubicacion: 'cuarto' },
  { id: 'camara', nombre: 'Cámara de vigilancia', forma: 'camara', componentes: ['sensorImagen', 'flash', 'fpgaMcu'], servicioRF: 'wifi5', dx_m: 1.4, dy_m: -1.4, z_m: 2.6, tam_m: [0.12, 0.12, 0.2], ubicacion: 'cuarto' },
  { id: 'bomba', nombre: 'Bomba de infusión', forma: 'bomba', componentes: ['fpgaMcu', 'flash', 'mosfetBipolar', 'bateria'], servicioRF: 'wifi24', dx_m: -0.7, dy_m: 0.55, z_m: 1.1, tam_m: [0.2, 0.25, 0.15], ubicacion: 'cuarto' },
  { id: 'pulsera', nombre: 'Pulsera de telemetría BLE', forma: 'pulsera', componentes: ['flash', 'fpgaMcu', 'bateria'], servicioRF: 'ble', dx_m: 0.25, dy_m: -0.3, z_m: 0.85, tam_m: [0.06, 0.02, 0.04], ubicacion: 'paciente' },
  { id: 'oximetro', nombre: 'Oxímetro de pulso', forma: 'oximetro', componentes: ['flash', 'fpgaMcu', 'mosfetBipolar', 'bateria'], servicioRF: 'ble', dx_m: 0.35, dy_m: 0.35, z_m: 0.85, tam_m: [0.06, 0.04, 0.05], ubicacion: 'paciente' },
  { id: 'tv', nombre: 'Televisión', forma: 'tv', componentes: ['flash', 'fpgaMcu', 'lcd', 'mosfetBipolar'], servicioRF: 'tvuhf', dx_m: 1.9, dy_m: 0, z_m: 1.8, tam_m: [0.08, 0.6, 1.0], ubicacion: 'cuarto' },
  { id: 'gateway', nombre: 'Gateway de telemetría BLE', forma: 'gateway', componentes: ['flash', 'fpgaMcu', 'mosfetBipolar'], servicioRF: 'ble', enEmisorDe: 'ble', dx_m: -0.35, dy_m: 0, z_m: 2.7, tam_m: [0.16, 0.05, 0.16], ubicacion: 'pasillo' },
  { id: 'router', nombre: 'Router / punto de acceso Wi-Fi', forma: 'router', componentes: ['flash', 'fpgaMcu', 'mosfetBipolar'], servicioRF: 'wifi5', enEmisorDe: 'wifi5', dx_m: 0.35, dy_m: 0, z_m: 2.7, tam_m: [0.22, 0.05, 0.22], ubicacion: 'pasillo' },
];

// ───────────────────────────── Fuente y parámetros ─────────────────────────────

export interface ParametrosTID {
  /** Actividad administrada (MBq). */
  A0_MBq: number;
  /** Γ como constante de tasa de kerma en aire (µGy·m²/(MBq·h)). */
  gamma_uGy_m2_MBq_h: number;
  /** Semivida física (h). */
  t12Fisico_h: number;
  /** Semivida biológica (h); Infinity = sólo decaimiento físico (conservador). */
  t12Biologico_h: number;
  /** Estancia en el cuarto por paciente (h). */
  estancia_h: number;
  pacientesAnio: number;
  /** Autoatenuación del cuerpo (1 = ninguna, conservador). */
  factorCuerpo: number;
  /** Años de servicio del equipo para el semáforo. */
  vidaUtil_anios: number;
  /** Altura del paciente (centro del torso sobre la cama, m). */
  zPaciente_m: number;
}

export const PARAMETROS_TID_POR_OMISION: ParametrosTID = {
  A0_MBq: 7400,
  gamma_uGy_m2_MBq_h: GAMMA_I131_UGY_M2_MBQ_H,
  t12Fisico_h: T12_FISICO_I131_H,
  t12Biologico_h: 24,
  estancia_h: 72,
  pacientesAnio: 100,
  factorCuerpo: 1,
  vidaUtil_anios: 10,
  zPaciente_m: 0.8,
};

/** Cociente de coeficientes de absorción de energía másica Si/aire a 364 keV (≈ 1.00). */
export const SI_SOBRE_AIRE_364KEV = 1.0;

/** Semivida efectiva: 1/T_ef = 1/T_f + 1/T_b. */
export function semividaEfectiva_h(t12Fisico_h: number, t12Biologico_h: number): number {
  if (!(t12Fisico_h > 0)) throw new Error('Semivida física inválida');
  if (!(t12Biologico_h > 0) || !Number.isFinite(t12Biologico_h)) return t12Fisico_h;
  return 1 / (1 / t12Fisico_h + 1 / t12Biologico_h);
}

/** Dosis integrada por µGy/h de tasa inicial durante la estancia (Gy por (µGy/h)). */
export function factorIntegracion_Gy_por_uGy_h(p: Pick<ParametrosTID, 't12Fisico_h' | 't12Biologico_h' | 'estancia_h'>): number {
  const T = semividaEfectiva_h(p.t12Fisico_h, p.t12Biologico_h);
  const l = Math.LN2 / T;
  return (1e-6 * (1 - Math.exp(-l * Math.max(0, p.estancia_h)))) / l;
}

/** Distancia mínima de la aproximación de fuente puntual (m). */
export const D_MIN_M = 0.1;

/** Gy(Si)/año en un punto a distancia 3D d (m) con transmisión T del blindaje. */
export function dosisAnual_Gy(d_m: number, transmision: number, p: ParametrosTID): number {
  const d = Math.max(d_m, D_MIN_M);
  const tasa0 = (p.gamma_uGy_m2_MBq_h * p.A0_MBq * p.factorCuerpo * Math.max(0, Math.min(1, transmision))) / (d * d);
  return tasa0 * factorIntegracion_Gy_por_uGy_h(p) * p.pacientesAnio * SI_SOBRE_AIRE_364KEV;
}

/** Fuente sintética de radioyodoterapia en la posición del paciente (px), para pedir la transmisión al motor. */
export function fuenteI131(x: number, y: number, A0_MBq: number): RadiationSource {
  const modality = MODALITIES.find((m) => m.id === 'radioiodine-i131');
  if (!modality) throw new Error('Modalidad radioiodine-i131 no encontrada');
  return {
    id: 'tid-paciente-i131', name: 'Paciente con I-131 (TID)', x, y, modality,
    workloadValue: A0_MBq, workloadUnit: 'MBq', nuclearActivity_GBq: A0_MBq / 1000, isocenterHeight_m: 0, useFactor: 1,
  };
}

/** Transmisión del blindaje entre el paciente y el punto (px), según el motor de dosis (1 sin barreras). */
export function transmisionBlindaje(
  barreras: Barrier[], paciente: { x: number; y: number }, punto: { x: number; y: number }, escala_m_px: number, A0_MBq: number,
): number {
  if (!barreras.length) return 1;
  const d = dosisEnPunto([fuenteI131(paciente.x, paciente.y, A0_MBq)], punto.x, punto.y, escala_m_px, { barriers: barreras });
  if (!(d.kermaSinBlindaje_mSv_semana > 0)) return 1;
  const t = d.kerma_mSv_semana / d.kermaSinBlindaje_mSv_semana;
  return Number.isFinite(t) ? Math.max(0, Math.min(1, t)) : 1;
}

// ───────────────────────────── Semáforo ─────────────────────────────

export type Semaforo = 'verde' | 'ambar' | 'rojo';

export interface EvaluacionTID {
  /** Componente más sensible (menor dosis de inicio) del equipo. */
  limitante: UmbralComponente;
  dosisVida_Gy: number;
  /** dosis en la vida útil / dosis de inicio del componente limitante. */
  fraccionInicio: number;
  semaforo: Semaforo;
  /** Años hasta llegar a la dosis de inicio (Infinity si la dosis es nula). */
  aniosHastaInicio: number;
}

/** Verde: < 10 % de la dosis de inicio en la vida útil; ámbar: 10–100 %; rojo: la supera. */
export function evaluarTID(componentes: readonly ClaseComponente[], dosisAnual: number, vidaUtil_anios: number): EvaluacionTID {
  if (!componentes.length) throw new Error('Equipo sin componentes');
  const limitante = componentes.map((c) => UMBRALES_COMPONENTE[c]).reduce((a, b) => (b.inicio_Gy < a.inicio_Gy ? b : a));
  const dosisVida = dosisAnual * vidaUtil_anios;
  const f = dosisVida / limitante.inicio_Gy;
  return {
    limitante,
    dosisVida_Gy: dosisVida,
    fraccionInicio: f,
    semaforo: f >= 1 ? 'rojo' : f >= 0.1 ? 'ambar' : 'verde',
    aniosHastaInicio: dosisAnual > 0 ? limitante.inicio_Gy / dosisAnual : Number.POSITIVE_INFINITY,
  };
}

export const COLOR_SEMAFORO: Readonly<Record<Semaforo, string>> = { verde: '#16a34a', ambar: '#f59e0b', rojo: '#dc2626' };

// ───────────────────────────── Malla TID (mismo enrejado que el campo RF) ─────────────────────────────

export interface MallaRef { nx: number; ny: number; x0: number; y0: number; celda_px: number; alturas_m: number[] }

export interface CampoTID extends MallaRef {
  nz: number;
  /** Gy(Si)/año por celda, k = (iz·ny + j)·nx + i. */
  dosis: Float32Array;
  /** Transmisión del blindaje en planta por celda (k = j·nx + i). */
  transmision: Float32Array;
}

/**
 * Gy/año en la malla del campo RF (mismas celdas y cortes): la transmisión del motor de dosis se calcula una vez en
 * planta (el motor es 2D) y la distancia es 3D en cada corte.
 */
export function calcularCampoTID(
  malla: MallaRef, barreras: Barrier[], paciente: { x: number; y: number }, escala_m_px: number, p: ParametrosTID,
): CampoTID {
  const { nx, ny, x0, y0, celda_px } = malla;
  const nz = malla.alturas_m.length;
  const T = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    T[j * nx + i] = transmisionBlindaje(barreras, paciente, { x: x0 + (i + 0.5) * celda_px, y: y0 + (j + 0.5) * celda_px }, escala_m_px, p.A0_MBq);
  }
  const dosis = new Float32Array(nx * ny * nz);
  for (let iz = 0; iz < nz; iz++) {
    const dz = malla.alturas_m[iz] - p.zPaciente_m;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const dx = (x0 + (i + 0.5) * celda_px - paciente.x) * escala_m_px, dy = (y0 + (j + 0.5) * celda_px - paciente.y) * escala_m_px;
      dosis[(iz * ny + j) * nx + i] = dosisAnual_Gy(Math.hypot(dx, dy, dz), T[j * nx + i], p);
    }
  }
  return { ...malla, alturas_m: [...malla.alturas_m], nz, dosis, transmision: T };
}

// ───────────────────────────── Escala logarítmica ─────────────────────────────

/** Décadas de la leyenda: 1 mGy/año … 100 Gy/año. */
export const ESCALA_LOG_TID = { min_Gy: 1e-3, max_Gy: 1e2 } as const;

/** Posición 0…1 de una dosis en la escala logarítmica (recortada). */
export function posicionLog(v: number, min = ESCALA_LOG_TID.min_Gy, max = ESCALA_LOG_TID.max_Gy): number {
  if (!(v > 0)) return 0;
  return Math.max(0, Math.min(1, (Math.log10(v) - Math.log10(min)) / (Math.log10(max) - Math.log10(min))));
}

/**
 * Rampa secuencial perceptual (magma/«inferno» simplificado: violeta oscuro → rojo → amarillo claro), monótona en
 * luminosidad para que se lea igual en modo claro y oscuro y en escala de grises.
 */
const PARADAS: [number, [number, number, number]][] = [
  [0, [40, 11, 84]], [0.25, [101, 21, 110]], [0.5, [187, 55, 84]], [0.75, [249, 142, 9]], [1, [252, 255, 164]],
];
export function colorLog(t: number): [number, number, number] {
  const x = Math.max(0, Math.min(1, t));
  for (let k = 1; k < PARADAS.length; k++) {
    const [t1, c1] = PARADAS[k];
    if (x <= t1) {
      const [t0, c0] = PARADAS[k - 1];
      const w = (x - t0) / (t1 - t0);
      return [0, 1, 2].map((i) => Math.round(c0[i] + w * (c1[i] - c0[i]))) as [number, number, number];
    }
  }
  return PARADAS[PARADAS.length - 1][1];
}

/** Corte horizontal de la malla TID a z (interpolación lineal entre cortes, como `corteHorizontal`). */
export function corteTID(c: CampoTID, z_m: number): Float32Array {
  const A = c.nx * c.ny, h = c.alturas_m;
  const out = new Float32Array(A);
  if (c.nz === 1 || z_m <= h[0]) { out.set(c.dosis.subarray(0, A)); return out; }
  if (z_m >= h[c.nz - 1]) { out.set(c.dosis.subarray((c.nz - 1) * A, c.nz * A)); return out; }
  let iz = 0;
  while (iz < c.nz - 2 && h[iz + 1] < z_m) iz++;
  const w = (z_m - h[iz]) / (h[iz + 1] - h[iz]);
  // Interpolación en log: la dosis varía como 1/d², lineal en log es más fiel que lineal en Gy.
  for (let k = 0; k < A; k++) {
    const a = c.dosis[iz * A + k], b = c.dosis[(iz + 1) * A + k];
    out[k] = a > 0 && b > 0 ? Math.exp((1 - w) * Math.log(a) + w * Math.log(b)) : (1 - w) * a + w * b;
  }
  return out;
}

export interface OpcionesImagenTID {
  alfa?: number;
  /** Superposición RF: nivel (dBm) por celda y umbral; las celdas sin servicio van rayadas y el umbral se contornea. */
  rf?: { nivel: ArrayLike<number>; umbral_dBm: number };
  /** Píxeles de imagen por celda (para el rayado y el contorno). */
  sub?: number;
}

/**
 * Imagen RGBA del corte TID (escala log) con, opcionalmente, la RF encima: rayado diagonal oscuro donde no hay
 * servicio y una línea blanca en el contorno del umbral. Así se ven juntos daño (color) y conectividad (rayado).
 */
export function imagenCorteTID(c: MallaRef, valores: ArrayLike<number>, o: OpcionesImagenTID = {}): ImageData {
  const sub = Math.max(1, Math.round(o.sub ?? (o.rf ? 4 : 1)));
  const W = c.nx * sub, H = c.ny * sub;
  const data = new Uint8ClampedArray(W * H * 4);
  const alfa = Math.round(255 * (o.alfa ?? 0.85));
  const sinServ = (i: number, j: number) => {
    if (!o.rf) return false;
    const v = o.rf.nivel[j * c.nx + i];
    return !(v >= o.rf.umbral_dBm);
  };
  for (let j = 0; j < c.ny; j++) for (let i = 0; i < c.nx; i++) {
    const [r, g, b] = colorLog(posicionLog(valores[j * c.nx + i]));
    const sin = sinServ(i, j);
    const borde = o.rf ? [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([di, dj]) => {
      const ii = i + di, jj = j + dj;
      return ii >= 0 && jj >= 0 && ii < c.nx && jj < c.ny && sinServ(ii, jj) !== sin;
    }) : false;
    for (let sj = 0; sj < sub; sj++) for (let si = 0; si < sub; si++) {
      const X = i * sub + si, Y = j * sub + sj;
      const q = (Y * W + X) * 4;
      let rr = r, gg = g, bb = b;
      if (sin && (X + Y) % 4 < 2) { rr = Math.round(r * 0.25); gg = Math.round(g * 0.25); bb = Math.round(b * 0.25); }
      if (borde && sin && (si === 0 || sj === 0 || si === sub - 1 || sj === sub - 1)) { rr = 255; gg = 255; bb = 255; }
      data[q] = rr; data[q + 1] = gg; data[q + 2] = bb; data[q + 3] = alfa;
    }
  }
  return typeof ImageData !== 'undefined' ? new ImageData(data, W, H) : ({ data, width: W, height: H } as unknown as ImageData);
}

/** Marcas de la leyenda log (una por década). */
export function marcasLeyendaTID(): { v: number; t: number; etiqueta: string }[] {
  const out: { v: number; t: number; etiqueta: string }[] = [];
  for (let e = Math.log10(ESCALA_LOG_TID.min_Gy); e <= Math.log10(ESCALA_LOG_TID.max_Gy) + 1e-9; e++) {
    const v = 10 ** e;
    out.push({ v, t: posicionLog(v), etiqueta: v >= 1 ? `${v} Gy` : `${Math.round(v * 1000)} mGy` });
  }
  return out;
}

// ───────────────────────────── Evaluación por equipo ─────────────────────────────

export interface EquipoColocado extends EquipoElectronico {
  /** Posición absoluta (px del plano) y altura (m). */
  x: number; y: number; z: number;
}

export interface ResultadoEquipo {
  equipo: EquipoColocado;
  distancia_m: number;
  transmision: number;
  tasaInicial_uGy_h: number;
  dosisPaciente_Gy: number;
  dosisAnual_Gy: number;
  evaluacion: EvaluacionTID;
}

export function evaluarEquipo(
  eq: EquipoColocado, barreras: Barrier[], paciente: { x: number; y: number }, escala_m_px: number, p: ParametrosTID,
): ResultadoEquipo {
  const d = Math.hypot((eq.x - paciente.x) * escala_m_px, (eq.y - paciente.y) * escala_m_px, eq.z - p.zPaciente_m);
  const T = transmisionBlindaje(barreras, paciente, eq, escala_m_px, p.A0_MBq);
  const anual = dosisAnual_Gy(d, T, p);
  const dd = Math.max(d, D_MIN_M);
  const tasa0 = (p.gamma_uGy_m2_MBq_h * p.A0_MBq * p.factorCuerpo * T) / (dd * dd);
  return {
    equipo: eq, distancia_m: d, transmision: T, tasaInicial_uGy_h: tasa0,
    dosisPaciente_Gy: tasa0 * factorIntegracion_Gy_por_uGy_h(p),
    dosisAnual_Gy: anual,
    evaluacion: evaluarTID(eq.componentes, anual, p.vidaUtil_anios),
  };
}

/** Estado de conectividad RF de un equipo con su nivel (dBm) y el umbral/margen de su servicio. */
export type EstadoRF = 'buena' | 'marginal' | 'sin-servicio' | 'sin-capa';
export function estadoRF(nivel_dBm: number | null, umbral_dBm: number, margen_dB: number): EstadoRF {
  if (nivel_dBm == null || Number.isNaN(nivel_dBm)) return 'sin-capa';
  if (nivel_dBm >= umbral_dBm + margen_dB) return 'buena';
  if (nivel_dBm >= umbral_dBm) return 'marginal';
  return 'sin-servicio';
}
export const COLOR_ESTADO_RF: Readonly<Record<EstadoRF, string>> = { buena: '#22c55e', marginal: '#eab308', 'sin-servicio': '#64748b', 'sin-capa': '#94a3b8' };

// ───────────────────────────── Muros del mapa RF → barreras para el motor de dosis ─────────────────────────────

/** Material RF (materialesRF) → código del catálogo de blindaje. Madera, vidrio común y agua no se cuentan (conservador). */
const CODIGO_GAMMA: Record<string, string> = {
  plomo: 'PB', acero: 'STEEL', concreto: 'CONCRETE235', ladrillo: 'BRICK', yeso: 'GYPSUM', vidrio_plomado: 'LEADGLASS',
};

/**
 * Barreras para el motor de dosis con las MISMAS capas que ve el mapa RF (incluidos los ajustes del diálogo y los
 * espesores supuestos), para que la gamma y la RF atraviesen los mismos muros.
 */
export function barrerasGammaDesdeParedes(
  paredes: readonly { id: string; nombre: string; x1: number; y1: number; x2: number; y2: number; barrera: { capas: readonly { material: string; espesor_mm: number }[] } }[],
  barrerasPlano: readonly Barrier[] = [],
): Barrier[] {
  const porId = new Map(barrerasPlano.map((b) => [b.id, b]));
  return paredes.map((w) => {
    const base = porId.get(w.id);
    const capas = w.barrera.capas.filter((c) => CODIGO_GAMMA[c.material] && c.espesor_mm > 0).map((c) => ({ materialCode: CODIGO_GAMMA[c.material], thickness_mm: c.espesor_mm }));
    return {
      ...(base ?? { barrierType: 'nuclear' as const, useFactor: 1, occupancyFactor: 1, designGoal_mSv_per_wk: 0.02 }),
      id: w.id, name: w.nombre, x1: w.x1, y1: w.y1, x2: w.x2, y2: w.y2,
      materialCode: capas[0]?.materialCode ?? 'CONCRETE235',
      thickness_mm: undefined, requiredThickness_mm: undefined,
      shieldingLayers: capas,
    } as Barrier;
  }).filter((b) => (b.shieldingLayers?.length ?? 0) > 0);
}
