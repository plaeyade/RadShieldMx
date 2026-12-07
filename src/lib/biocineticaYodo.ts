/**
 * Tarea 125 — biocinética del I-131 terapéutico para el mapa 3D del cuarto: el paciente como fuente que
 * DECAE y se VACÍA, y las excretas (orina y heces) como fuentes que aparecen en el sanitario y el drenaje.
 *
 * Modelo compartimental (cinética lineal de primer orden + decaimiento físico en todos los compartimentos):
 *
 *   estómago ──k_abs──▶ sangre (yoduro) ──k_tir──▶ tiroides/remanente ──k_org──▶ sangre (yodo orgánico)
 *                          │                                                         │
 *                          ├──k_ren──▶ vejiga ──vaciado cada T_v──▶ orina (sanitario → drenaje/tanque)
 *                          └──k_int──▶ colon ──k_col──▶ heces (sanitario → drenaje/tanque)        │
 *                                                       ◀─────────── orgánico: 80 % orina, 20 % heces
 *
 * Constantes por omisión: forma del modelo sistémico del yodo de ICRP 137 (2017) simplificada, con valores
 * ILUSTRATIVOS [POR VERIFICAR contra ICRP 128/137 en texto completo, regla a]. La captación del tejido y su
 * vida media efectiva deben venir del rastreo del paciente (YODA / gemelo), no de estas constantes.
 * El sanitario descarga a un drenaje con tanque de decaimiento o al drenaje municipal (`destinoExcretas`).
 *
 * Salida: actividad (MBq) por compartimento en el tiempo y las `FuenteMalla` del instante t para
 * `calculateDoseAtPoint` (mallaNuclear.ts). Investigación; no sustituye la memoria analítica firmada.
 */
import type { FuenteMalla } from './mallaNuclear';

export const T_FISICA_I131_H = 192.6; // 8.025 d [ENSDF; POR VERIFICAR]

export interface ParametrosBiocinetica {
  /** Actividad administrada (MBq). */
  actividad_MBq: number;
  /** Semivida de vaciamiento gástrico / absorción (h). */
  tAbs_h: number;
  /** Fracción del yoduro sanguíneo que capta la tiroides o el remanente (0–1; rastreo). */
  captacion: number;
  /** Semivida biológica del yoduro en sangre (h): reparte entre tiroides, riñón e intestino. */
  tSangre_h: number;
  /** Fracción del yoduro que va al intestino (secreción salival/gástrica perdida en heces). */
  fraccionIntestino: number;
  /** Semivida biológica de la tiroides/remanente (h) antes de liberar yodo orgánico. */
  tTiroides_h: number;
  /** Semivida del yodo orgánico en sangre (h). */
  tOrganico_h: number;
  /** Fracción del yodo orgánico excretada por heces (resto por orina). */
  fraccionOrganicoHeces: number;
  /** Tránsito colónico (h, semivida). */
  tColon_h: number;
  /** Intervalo de vaciamiento vesical (h). */
  vaciado_h: number;
}

export const BIOCINETICA_ABLACION: ParametrosBiocinetica = {
  actividad_MBq: 3700,
  tAbs_h: 0.5,
  captacion: 0.02, // remanente tras tiroidectomía total [ilustrativo]
  tSangre_h: 6,
  fraccionIntestino: 0.02,
  tTiroides_h: 80 * 24 / 10, // ≈ 8 d biológica → T_ef ≈ 4 d en el remanente [ilustrativo]
  tOrganico_h: 12 * 24,
  fraccionOrganicoHeces: 0.2,
  tColon_h: 24,
  vaciado_h: 3,
};

export interface EstadoBiocinetico {
  t_h: number;
  estomago: number;
  sangre: number;
  tiroides: number;
  organico: number;
  vejiga: number;
  colon: number;
  /** Acumulado en el sanitario/drenaje (decae) por cada vía. */
  orina: number;
  heces: number;
}

const ln2 = Math.LN2;

/** Integra el modelo con paso `dt_h` (Euler exponencial por compartimento; dt ≤ 0.05 h recomendado). */
export function simularBiocinetica(p: ParametrosBiocinetica, horas: number, dt_h = 0.02, cadaH = 1): EstadoBiocinetico[] {
  const lf = ln2 / T_FISICA_I131_H;
  const kAbs = ln2 / p.tAbs_h;
  const kS = ln2 / p.tSangre_h;
  const kTir = kS * p.captacion;
  const kInt = kS * p.fraccionIntestino;
  const kRen = kS - kTir - kInt;
  if (kRen <= 0) throw new Error('captacion + fraccionIntestino debe ser < 1');
  const kT = ln2 / p.tTiroides_h;
  const kO = ln2 / p.tOrganico_h;
  const kC = ln2 / p.tColon_h;
  const s: EstadoBiocinetico = { t_h: 0, estomago: p.actividad_MBq, sangre: 0, tiroides: 0, organico: 0, vejiga: 0, colon: 0, orina: 0, heces: 0 };
  const out: EstadoBiocinetico[] = [{ ...s }];
  const pasos = Math.round(horas / dt_h);
  const cada = Math.max(1, Math.round(cadaH / dt_h));
  let ultimoVaciado = 0;
  for (let i = 1; i <= pasos; i++) {
    const fEst = s.estomago * kAbs, fTir = s.sangre * kTir, fRen = s.sangre * kRen, fInt = s.sangre * kInt;
    const fOrg = s.tiroides * kT, fOut = s.organico * kO, fCol = s.colon * kC;
    s.estomago += dt_h * (-fEst);
    s.sangre += dt_h * (fEst - fTir - fRen - fInt);
    s.tiroides += dt_h * (fTir - fOrg);
    s.organico += dt_h * (fOrg - fOut);
    s.vejiga += dt_h * (fRen + fOut * (1 - p.fraccionOrganicoHeces));
    s.colon += dt_h * (fInt + fOut * p.fraccionOrganicoHeces - fCol);
    s.heces += dt_h * fCol;
    const dec = Math.exp(-lf * dt_h);
    s.estomago *= dec; s.sangre *= dec; s.tiroides *= dec; s.organico *= dec;
    s.vejiga *= dec; s.colon *= dec; s.orina *= dec; s.heces *= dec;
    s.t_h = i * dt_h;
    if (s.t_h - ultimoVaciado >= p.vaciado_h - 1e-9) { // micción: la vejiga pasa al sanitario
      s.orina += s.vejiga; s.vejiga = 0; ultimoVaciado = s.t_h;
    }
    if (i % cada === 0) out.push({ ...s });
  }
  return out;
}

/** Actividad que sigue en el cuerpo (todo menos lo excretado). */
export function enCuerpo(e: EstadoBiocinetico): number {
  return e.estomago + e.sangre + e.tiroides + e.organico + e.vejiga + e.colon;
}

export interface PosicionesCuarto {
  /** Centro del paciente (cama) en m; cuello/tiroides y pelvis/vejiga separados ~0.5 m en la cama. */
  cuello: { x: number; y: number };
  abdomen: { x: number; y: number };
  pelvis: { x: number; y: number };
  sanitario: { x: number; y: number };
  /** Tanque de decaimiento o registro del drenaje; null si la descarga es directa al drenaje municipal. */
  tanque: { x: number; y: number } | null;
}

/**
 * Fuentes puntuales del instante para la malla de dosis: tiroides (cuello), sangre+estómago+orgánico
 * (abdomen), vejiga+colon (pelvis), excretas (sanitario) y, si hay tanque, la fracción ya descargada.
 * `fraccionEnTanque`: parte de lo excretado que ya bajó del sanitario (0–1; por omisión 0.9): va al tanque o,
 * sin tanque (drenaje municipal), sale del cuarto.
 */
export function fuentesDelInstante(e: EstadoBiocinetico, pos: PosicionesCuarto, fraccionEnTanque = 0.9): FuenteMalla[] {
  const f = (x: number, y: number, MBq: number): FuenteMalla => ({ x, y, activity_GBq: MBq / 1000, nuclide: 'I-131', useTime_h: 1 });
  const excretas = e.orina + e.heces;
  // Lo que ya bajó del sanitario: al tanque si lo hay; si la descarga es al drenaje municipal, sale del
  // cuarto (06-12-2026: antes se quedaba TODO en el sanitario y la dosis junto a él crecía sin límite).
  const descargado = excretas * fraccionEnTanque;
  const lista = [
    f(pos.cuello.x, pos.cuello.y, e.tiroides),
    f(pos.abdomen.x, pos.abdomen.y, e.estomago + e.sangre + e.organico),
    f(pos.pelvis.x, pos.pelvis.y, e.vejiga + e.colon),
    f(pos.sanitario.x, pos.sanitario.y, excretas - descargado),
  ];
  if (pos.tanque) lista.push(f(pos.tanque.x, pos.tanque.y, descargado));
  return lista.filter((s) => s.activity_GBq > 0);
}

/**
 * Horizonte de la simulación (decisión del propietario, 06-12-2026): 7 días post-I-131 por omisión; 15 o 30
 * días SÓLO en casos especiales (lactancia, falla renal en diálisis, pediátricos), donde la eliminación es
 * más lenta o el contacto cercano pesa más.
 */
export type CasoEspecial = 'lactancia' | 'dialisis' | 'pediatrico';

export function horizonteDias(caso?: CasoEspecial | null, largo: 15 | 30 = 15): number {
  return caso ? largo : 7;
}
