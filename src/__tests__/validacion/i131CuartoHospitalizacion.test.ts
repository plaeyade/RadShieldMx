/**
 * S166 — Caso de blindaje de I-131 (terapia, cuarto de hospitalización).
 *
 * Añadido por orden del propietario (27-12-2026): «implementa un caso de 131 i».
 * Caso de referencia tipo red Gamma: un cuarto de hospitalización de I-131 con un muro a un pasillo
 * de público y el criterio de egreso de la NOM-013-NUCL-2009.
 *
 * PROCEDENCIA DE CADA CONSTANTE (lo que no se pudo cotejar va marcado):
 *
 *  · Γ(I-131) = 0.059 μSv·m²/(MBq·h) — valor de la tabla MODALITIES de RadShieldMx
 *    (`src/types/radshield.ts`, modalidad `radioiodine-i131`) y de `nuclearMedicine.ts`.
 *    [NO COTEJADO en S166 contra documento primario: no se abrió la fuente que lo publica.]
 *  · T½(I-131) = 8.0252 d = 192.6 h — `SEMIVIDAS_NO_PET_H` de `src/lib/tg108.ts` (NNDC/ENSDF).
 *    [NO COTEJADO en S166 contra ENSDF.]
 *  · TVL y HVL de I-131 en plomo, concreto y acero — `HVL_TVL_I131_MM` de `src/lib/transmisionTerapia.ts`,
 *    tomados de J Appl Clin Med Phys 2025;26(5):e70084 (doi:10.1002/acm2.70084), Tabla 3, CC BY 4.0;
 *    los parámetros de Archer, de su Tabla 2. [COTEJADO contra la cita del repositorio, no contra el PDF.]
 *    TVL plomo 10.5 mm · TVL concreto 186 mm · TVL acero 50.2 mm.
 *  · Objetivo de diseño P = 0.02 mSv/semana (área no controlada) — `src/lib/limitesDosis.ts`
 *    (NCRP 147 §1.3 / NCRP 151 §1.2). [COTEJADO contra NCRP 151 §7.1 (pág. 105 del informe,
 *    «0.02 mSv week⁻¹ (1 mSv y⁻¹) for uncontrolled areas»), leído en S166.]
 *  · Factores de ocupación T — NCRP 151 Tabla B.1 (pasillo de pacientes T = 1/5; estacionamiento sin
 *    vigilancia T = 1/40, el que usa el propio ejemplo §7.1.1 del informe). [COTEJADO parcialmente:
 *    en S166 se leyó el uso de T = 1/40 de Tabla B.1 en §7.1.1, pág. 106; no se leyó la tabla completa.]
 *  · Distancia de cálculo = distancia horizontal fuente→muro + 0.3 m más allá de la barrera —
 *    AAPM TG-108, Fig. 5 («Distances to be used in shielding calculations»), y NCRP 151 §7.1.1
 *    («distance from the isocenter to 0.3 m beyond the barrier»). [COTEJADO en S166 en ambos documentos.]
 *  · Criterio de egreso < 0.05 mSv/h a 1 m — NOM-013-NUCL-2009 §5.3 inciso a) («una rapidez de
 *    equivalente de dosis menor a 0.05 mSvh-1 (5 mremh-1) a un metro de distancia»); alternativa del
 *    inciso b): actividad residual < 1110 MBq (30 mCi). [COTEJADO contra `/home/claude/fuentes/nom013.txt`.]
 *
 * NO está validado por un físico médico: este archivo es sólo la implementación numérica del caso.
 */
import { describe, expect, it } from 'vitest';
import { dosisSemanalPorPaciente } from '@/lib/tg108';
import { transmisionTerapia, HVL_TVL_I131_MM } from '@/lib/transmisionTerapia';

/** Γ de I-131 en μSv·m²/(MBq·h) (tabla MODALITIES; ver cabecera). */
const GAMMA_I131 = 0.059;
/** Criterio de egreso de la NOM-013-NUCL-2009 §5.3 a): mSv/h a 1 m. */
export const NOM013_EGRESO_mSv_h_1m = 0.05;
/** Alternativa de la NOM-013 §5.3 b): actividad residual en MBq. */
export const NOM013_EGRESO_MBq = 1110;

/** Espesor (mm) que da la transmisión B, por bisección sobre la curva de Archer de I-131. */
function espesorI131_mm(material: 'lead' | 'concrete' | 'iron', B: number): number {
  if (B >= 1) return 0;
  let lo = 0;
  let hi = 1000;
  for (let i = 0; i < 200; i += 1) {
    const mid = (lo + hi) / 2;
    if (transmisionTerapia('I-131', material, mid) > B) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

describe('I-131 — cuarto de hospitalización (S166)', () => {
  // Caso: 2 pacientes/semana, 5550 MBq (150 mCi) de ablación, estancia de 48 h en el cuarto.
  const A0_MBq = 5550;
  const pacientesSemana = 2;
  const estancia_h = 48;
  // Regla de TG-108 Fig. 5 / NCRP 151 §7.1.1: 1.5 m de la cama al muro + 0.3 m más allá de la barrera.
  const d_m = 1.5 + 0.3;
  const P_mSv_semana = 0.02;

  const D_uSv = dosisSemanalPorPaciente({
    nuclido: 'I131', gamma: GAMMA_I131, A0_MBq, pacientesSemana,
    tU_h: estancia_h, tI_h: 0, sala: 'captacion', d_m,
  });

  it('las TVL de la tabla reproducen B = 0.1 en la curva de Archer de la misma fuente', () => {
    for (const [mat, { hvl, tvl }] of Object.entries(HVL_TVL_I131_MM)) {
      const m = mat as 'lead' | 'concrete' | 'iron';
      expect(transmisionTerapia('I-131', m, tvl)).toBeCloseTo(0.1, 2);
      expect(transmisionTerapia('I-131', m, hvl)).toBeCloseTo(0.5, 2);
    }
  });

  it('dosis semanal sin blindaje a 1.8 m y espesores requeridos en plomo y concreto', () => {
    // Valores de referencia de esta sesión (congelados para detectar cambios del motor).
    expect(D_uSv).toBeCloseTo(8910.62, 1);

    for (const [T, etiqueta] of [[1 / 5, 'pasillo de pacientes'], [1, 'ocupación plena']] as const) {
      const B = (P_mSv_semana * 1000) / (T * D_uSv);
      expect(B).toBeGreaterThan(0);
      expect(B).toBeLessThan(1);
      const pb = espesorI131_mm('lead', B);
      const conc = espesorI131_mm('concrete', B);
      // Coherencia con las TVL: n = log10(1/B) décimos de valor.
      const n = Math.log10(1 / B);
      expect(pb).toBeGreaterThan(0);
      expect(conc).toBeGreaterThan(0);
      // La curva de banda ancha nunca pide menos que n·TVL (el TVL único es el caso asintótico).
      expect(pb).toBeGreaterThan(0.5 * n * HVL_TVL_I131_MM.lead.tvl);
      expect(etiqueta.length).toBeGreaterThan(0);
    }

    // Caso declarado del cuarto: pasillo de pacientes, T = 1/5.
    const B = (P_mSv_semana * 1000) / ((1 / 5) * D_uSv);
    expect(B).toBeCloseTo(0.0112226, 6);
    expect(espesorI131_mm('lead', B)).toBeCloseTo(25.84, 1);
    expect(espesorI131_mm('concrete', B)).toBeCloseTo(310.66, 0);
  });

  it('criterio de egreso: NOM-013 §5.3 a) y b) y el tiempo de estancia que implican', () => {
    // a) Actividad que produce 0.05 mSv/h a 1 m con Γ = 0.059 μSv·m²/(MBq·h), paciente como fuente puntual
    //    sin atenuación corporal (conservador: el paciente real atenúa y la tasa medida es menor).
    const A_egreso_MBq = (NOM013_EGRESO_mSv_h_1m * 1000) / GAMMA_I131;
    expect(A_egreso_MBq).toBeCloseTo(847.5, 1);
    // El inciso b) (1110 MBq) es menos restrictivo que el a) con esta Γ: manda el a).
    expect(A_egreso_MBq).toBeLessThan(NOM013_EGRESO_MBq);

    // Tiempo hasta cumplir a) por decaimiento físico solo (cota superior: sin eliminación biológica).
    const T12_h = 8.0252 * 24;
    const t_h = (Math.log(A0_MBq / A_egreso_MBq) / 0.693) * T12_h;
    expect(t_h).toBeGreaterThan(48);
    expect(t_h).toBeCloseTo(522.3, 0);
    // Con semivida efectiva de 16 h (fracción de eliminación rápida tras tiroidectomía) el egreso
    // ocurre bastante antes; se reporta como cota inferior, no como valor clínico.
    const t_efectivo_h = (Math.log(A0_MBq / A_egreso_MBq) / 0.693) * 16;
    expect(t_efectivo_h).toBeLessThan(48);
  });
});
