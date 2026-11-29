/**
 * Mapa RF — ¿afecta la radiación del paciente con I-131 a la señal Bluetooth? (docs/MAPA-RF.md §3)
 *
 * 1) Propagación: NO de forma apreciable. La gamma ioniza el aire, pero los electrones libres se adhieren al O₂ en
 *    ~10 ns: a 0.3 m de 7.4 GBq (≈ 4.7 mGy/h) quedan ~3·10³ electrones/m³, unas 10¹³–10¹⁴ veces menos que la densidad
 *    crítica de 2.4 GHz (7·10¹⁶ m⁻³). Los iones llegan a ~4·10¹¹ m⁻³ junto a la cama (cientos de veces la densidad
 *    natural), pero son ~5·10⁴ veces más pesados que un electrón y no responden a 2.4 GHz.
 * 2) Electrónica del dispositivo: dosis acumulada (TID). Se cuantifica con la tasa de dosis del paciente y se compara
 *    con las fallas documentadas de electrónica comercial (COTS: 20–100 krad(Si) = 200–1 000 Gy).
 */
import { F_BLE_GHZ } from './materialesRF';

const E = 1.602176634e-19; // C
const ME = 9.1093837e-31; // kg
const EPS0 = 8.8541878128e-12; // F/m
/** Energía media por par iónico en aire seco, W = 33.97 eV (ICRU 31 / ICRU 90). */
export const W_AIRE_EV = 33.97;
/** Densidad del aire a 20 °C y 1 atm (kg/m³). */
export const RHO_AIRE = 1.205;
/** Tiempo de adhesión de electrones libres al O₂ a presión atmosférica (orden de magnitud, s). */
export const TAU_ADHESION_S = 1e-8;
/** Coeficiente de recombinación ion–ion en aire (m³/s), ~1.6·10⁻⁶ cm³/s. */
export const ALFA_RECOMBINACION = 1.6e-12;

/** Densidad crítica de electrones para que el plasma refleje la frecuencia f: n_c = ε0·m_e·ω²/e² (m⁻³). */
export function densidadCritica_m3(f_GHz = F_BLE_GHZ): number {
  const w = 2 * Math.PI * f_GHz * 1e9;
  return (EPS0 * ME * w * w) / (E * E);
}

export interface IonizacionAire {
  tasaPares_m3_s: number;
  electronesLibres_m3: number;
  iones_m3: number;
  densidadCritica_m3: number;
  /** n_e / n_c: la fracción de la densidad crítica (≪ 1 = sin efecto sobre la propagación). */
  fraccionCritica: number;
  /** Atenuación por electrones libres (dB/m), régimen colisional: ≈ 8.686·(ωp²·ν)/(2c·(ω²+ν²)). */
  atenuacionPlasma_dB_m: number;
}

/** Ionización del aire por una tasa de kerma en aire (µGy/h) y su efecto sobre 2.4 GHz. */
export function ionizacionAire(tasa_uGy_h: number, f_GHz = F_BLE_GHZ): IonizacionAire {
  const gy_s = (tasa_uGy_h * 1e-6) / 3600;
  const q = (gy_s * RHO_AIRE) / (W_AIRE_EV * E); // pares/(m³·s)
  const ne = q * TAU_ADHESION_S;
  const ni = Math.sqrt(q / ALFA_RECOMBINACION);
  const nc = densidadCritica_m3(f_GHz);
  const w = 2 * Math.PI * f_GHz * 1e9;
  const wp2 = (ne * E * E) / (EPS0 * ME);
  const nu = 1e12; // frecuencia de colisión electrón–molécula en aire a 1 atm (~10¹² s⁻¹)
  const alfa = (wp2 * nu) / (2 * 299_792_458 * (w * w + nu * nu));
  return { tasaPares_m3_s: q, electronesLibres_m3: ne, iones_m3: ni, densidadCritica_m3: nc, fraccionCritica: ne / nc, atenuacionPlasma_dB_m: 8.686 * alfa };
}

/** Γ de I-131 como constante de tasa de kerma en aire, µGy·m²/(MBq·h) (valor verificado en la Fase 8c). */
export const GAMMA_I131_UGY_M2_MBQ_H = 0.057;
export const T12_FISICO_I131_H = 8.0252 * 24;

/** Tasa de kerma en aire de una fuente puntual sin blindaje (µGy/h): Γ·A/d². */
export function tasaDosisPuntual_uGy_h(A_MBq: number, d_m: number, gamma = GAMMA_I131_UGY_M2_MBQ_H): number {
  const d = Math.max(d_m, 0.05); // por debajo de 5 cm la aproximación puntual deja de valer (autoatenuación, tamaño)
  return (gamma * A_MBq) / (d * d);
}

/** Dosis acumulada (Gy) durante la estancia con semivida efectiva: Ḋ0·(T/ln2)·(1 − e^{−ln2·t/T}). */
export function dosisAcumulada_Gy(tasa0_uGy_h: number, estancia_h: number, t12Efectiva_h = T12_FISICO_I131_H): number {
  const l = Math.LN2 / t12Efectiva_h;
  return (tasa0_uGy_h * 1e-6 * (1 - Math.exp(-l * estancia_h))) / l;
}

/**
 * Umbrales de dosis total (TID) para electrónica comercial.
 * - `fallaCOTS_Gy` = 200 Gy (20 krad(Si)): primera falla catastrófica de microcontroladores COTS en ensayos con gamma
 *   (INL/OSTI 1238384, «Radiation hardened electronics destined for severe nuclear reactor environments»: 20–83 krad).
 * - `precaucion_Gy` = 10 Gy (1 krad(Si)): margen ×20 bajo esa falla, para partes no ensayadas (flash, fotodiodos del
 *   PPG, reguladores). Es un criterio de este modelo, no un límite normativo.
 */
export const UMBRAL_TID = { precaucion_Gy: 10, fallaCOTS_Gy: 200 } as const;

export type NivelTID = 'sin-efecto' | 'precaucion' | 'riesgo';
export function nivelTID(dosis_Gy: number): NivelTID {
  if (dosis_Gy >= UMBRAL_TID.fallaCOTS_Gy) return 'riesgo';
  if (dosis_Gy >= UMBRAL_TID.precaucion_Gy) return 'precaucion';
  return 'sin-efecto';
}
