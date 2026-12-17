/**
 * Tarea 142 — yodo-131 en el AIRE del cuarto de hospitalización: el paciente exhala, el cuarto
 * ventila, y parte de lo exhalado se deposita en las superficies.
 *
 * Se apoya en la tarea 125 (`biocineticaYodo.ts`), que ya entrega la actividad en el cuerpo en
 * función del tiempo. Aquí la exhalación es una fuga de ese compartimento:
 *
 *                     cuerpo (biocineticaYodo)
 *                            │  k_ex
 *                            ▼
 *        ┌──────────── aire del cuarto ────────────┐
 *        │  orgánico (≥95 %)   elemental   aerosol │   volumen V, bien mezclado
 *        └───┬──────────────────┬────────────┬─────┘
 *            │ ventilación      │ depósito   │ depósito
 *            ▼ (ACH)            ▼ superficie ▼ superficie      (+ decaimiento físico en todos)
 *
 * Balance por forma química i, cuarto bien mezclado:
 *
 *   dC_i/dt = f_i · k_ex · A_cuerpo(t) / V  −  (λ_vent + λ_dep,i + λ_fis) · C_i
 *
 * con λ_dep,i = v_d,i · S / V (velocidad de depósito por relación superficie/volumen).
 *
 * TRES FORMAS, porque se comportan distinto y la dosis por inhalación también:
 *   - orgánica (yoduro de metilo y afines): ≥95 % de lo exhalado; NO se deposita y los filtros
 *     comunes no la retienen, así que solo sale por ventilación y decaimiento;
 *   - elemental (I2): reactiva, se deposita rápido en superficies;
 *   - aerosol (AMAD 1 µm): depósito lento.
 *
 * PROCEDENCIA DE LOS VALORES, y hasta dónde llegan (regla a):
 *   - Que el paciente exhala y en qué formas: Schomäcker et al., Eur J Nucl Med Mol Imaging
 *     2011;38:2165-72, 47 pacientes hasta 26 h. SOLO RESUMEN LEÍDO: el valor humano de f_ex está
 *     pendiente del texto completo.
 *   - Magnitud 0.2-0.3 % de lo administrado, integrado, y predominio orgánico: MODELO ANIMAL
 *     (ratones), Biomedicines 2025;13:897. Evidencia baja; es lo que se usa por omisión aquí.
 *   - >95 % en formas orgánicas volátiles: revisión narrativa, Int J Mol Sci 2026;27:590.
 *   - Contrastar contra lo medido: 28 a 492 Bq/m³ de fracción gaseosa en sala de preparación y
 *     estación de enfermería, Radiat Environ Biophys 2018;57:77-82.
 *   - Tamaño de partícula: NO hay mediciones en cuartos de terapia. AMAD 1 µm es el valor por
 *     omisión de ICRP para público; en accidentes el I-131 particulado fue más fino (≈0.5 µm).
 *
 * Las velocidades de depósito y los coeficientes de dosis de abajo son ILUSTRATIVOS y están
 * marcados POR VERIFICAR. No se usan para ninguna decisión clínica ni para la memoria analítica
 * firmada: esto es investigación, y la validación prevista es el muestreo con carbón activado y
 * filtro en Toluca, junto con las mediciones de C-01.
 */
import { simularBiocinetica, enCuerpo, type ParametrosBiocinetica, type EstadoBiocinetico, T_FISICA_I131_H } from './biocineticaYodo';

const ln2 = Math.LN2;

export type FormaYodo = 'organico' | 'elemental' | 'aerosol';

export interface ParametrosAire {
  /** Volumen del cuarto (m³). */
  volumen_m3: number;
  /** Superficie interior total disponible para depósito (m²): muros, piso, techo, mobiliario. */
  superficie_m2: number;
  /** Recambios de aire por hora del plano (ACH, h⁻¹). */
  ach: number;
  /**
   * Constante de exhalación (h⁻¹): fracción de la actividad EN EL CUERPO que se exhala por hora.
   * Por omisión se calibra con `calibrarKex` para que lo exhalado integrado dé la fracción de la
   * literatura animal. No es un dato humano medido.
   */
  kEx_h: number;
  /** Reparto de lo exhalado entre las tres formas (debe sumar 1). */
  fraccion: Record<FormaYodo, number>;
  /** Velocidad de depósito en superficie por forma (m/h). */
  vDeposito_m_h: Record<FormaYodo, number>;
}

/**
 * Reparto por omisión: >95 % orgánico (Int J Mol Sci 2026;27:590). El resto se divide entre
 * elemental y aerosol a falta de medición que los separe en cuartos de terapia.
 */
export const FRACCION_FORMAS: Record<FormaYodo, number> = {
  organico: 0.95,
  elemental: 0.03,
  aerosol: 0.02,
};

/**
 * Velocidades de depósito [ILUSTRATIVAS, POR VERIFICAR].
 * - orgánico: 0 por definición del modelo; no se deposita y los filtros comunes no lo retienen.
 * - elemental: I2 es reactivo con superficies; se toma 9 m/h (2.5e-3 m/s), dentro del orden que
 *   se cita para yodo elemental en interiores.
 * - aerosol 1 µm: el mínimo de la curva de depósito por tamaño; se toma 0.36 m/h (1e-4 m/s).
 */
export const V_DEPOSITO: Record<FormaYodo, number> = {
  organico: 0,
  elemental: 9.0,
  aerosol: 0.36,
};

export const AIRE_CUARTO_TIPICO: ParametrosAire = {
  volumen_m3: 40,     // ≈ 3.5 × 4 × 2.9 m
  superficie_m2: 90,
  ach: 6,             // cuarto de aislamiento con extracción [POR VERIFICAR contra el plano]
  kEx_h: 1.0e-4,
  fraccion: FRACCION_FORMAS,
  vDeposito_m_h: V_DEPOSITO,
};

export interface EstadoAire {
  t_h: number;
  /** Concentración en el aire por forma (Bq/m³). */
  concentracion: Record<FormaYodo, number>;
  /** Suma de las tres formas (Bq/m³), que es lo comparable con lo medido en hospitales. */
  total_Bq_m3: number;
  /** Actividad acumulada depositada en superficies (MBq, ya decaída). */
  depositado_MBq: number;
  /** Actividad acumulada expulsada por la ventilación (MBq, ya decaída). */
  ventilado_MBq: number;
}

/** Constante de pérdida por depósito (h⁻¹) de una forma, dada la geometría del cuarto. */
export function lambdaDeposito(p: ParametrosAire, forma: FormaYodo): number {
  return (p.vDeposito_m_h[forma] * p.superficie_m2) / p.volumen_m3;
}

/**
 * Simula la concentración en el aire sobre la curva de la tarea 125.
 *
 * `bio` son los parámetros de la biocinética; `horas` el horizonte (7 d por omisión en la 125,
 * 15/30 sólo en lactancia, diálisis o pediátricos). `dt_h` debe ser pequeño frente a la constante
 * de pérdida más rápida: con ACH 6 y depósito elemental, 1/λ ≈ 0.04 h, así que dt ≤ 0.005 h.
 */
export function simularAire(
  bio: ParametrosBiocinetica,
  aire: ParametrosAire,
  horas: number,
  dt_h = 0.004,
  cadaH = 1,
): EstadoAire[] {
  const suma = Object.values(aire.fraccion).reduce((a, b) => a + b, 0);
  if (Math.abs(suma - 1) > 1e-6) throw new Error(`las fracciones de forma suman ${suma}, deben sumar 1`);
  if (dt_h <= 0) throw new Error('dt_h debe ser positivo');

  const lf = ln2 / T_FISICA_I131_H;
  const formas: FormaYodo[] = ['organico', 'elemental', 'aerosol'];
  const lDep = Object.fromEntries(formas.map((f) => [f, lambdaDeposito(aire, f)])) as Record<FormaYodo, number>;

  // La biocinética se integra con su propio paso y se interpola: es la fuente, no el estado.
  const curva = simularBiocinetica(bio, horas, Math.min(dt_h, 0.02), 0);
  const cuerpoEn = (t: number): number => {
    if (curva.length === 0) return 0;
    const paso = curva.length > 1 ? curva[1].t_h - curva[0].t_h : 1;
    const i = Math.min(curva.length - 1, Math.max(0, Math.floor(t / paso)));
    const j = Math.min(curva.length - 1, i + 1);
    const w = paso > 0 ? Math.min(1, Math.max(0, (t - curva[i].t_h) / paso)) : 0;
    return enCuerpo(curva[i]) * (1 - w) + enCuerpo(curva[j]) * w;
  };

  const C: Record<FormaYodo, number> = { organico: 0, elemental: 0, aerosol: 0 };
  let depositado = 0;
  let ventilado = 0;
  const salida: EstadoAire[] = [];
  const pasos = Math.round(horas / dt_h);
  let proxima = 0;

  for (let n = 0; n <= pasos; n++) {
    const t = n * dt_h;

    if (cadaH <= 0 || t >= proxima - 1e-9) {
      salida.push({
        t_h: t,
        concentracion: { ...C },
        total_Bq_m3: C.organico + C.elemental + C.aerosol,
        depositado_MBq: depositado,
        ventilado_MBq: ventilado,
      });
      if (cadaH > 0) proxima += cadaH;
    }
    if (n === pasos) break;

    // Fuente del paso: lo que el cuerpo exhala, en MBq, repartido entre formas.
    const exhalado_MBq = aire.kEx_h * cuerpoEn(t) * dt_h;

    for (const f of formas) {
      const lTot = aire.ach + lDep[f] + lf;
      // Solución exacta del paso con fuente constante: evita que un ACH alto inestabilice Euler.
      const aporte_Bq_m3 = (aire.fraccion[f] * exhalado_MBq * 1e6) / aire.volumen_m3 / dt_h; // Bq/m³ por hora
      const eq = lTot > 0 ? aporte_Bq_m3 / lTot : aporte_Bq_m3 * dt_h;
      const dec = Math.exp(-lTot * dt_h);
      const antes = C[f];
      C[f] = eq + (antes - eq) * dec;
      // Lo perdido en el paso se reparte entre depósito y ventilación en proporción a sus λ.
      const medio = lTot > 0 ? (antes - C[f] + aporte_Bq_m3 * dt_h) : 0;
      if (lTot > 0 && medio > 0) {
        const perdido_MBq = (medio * aire.volumen_m3) / 1e6;
        depositado += (perdido_MBq * lDep[f]) / lTot;
        ventilado += (perdido_MBq * aire.ach) / lTot;
      }
    }
  }
  return salida;
}

/**
 * Coeficientes de dosis efectiva comprometida por inhalación de I-131, Sv/Bq [POR VERIFICAR
 * contra el texto completo de ICRP 119; pendiente en la lista de textos completos, regla a].
 *
 * La literatura revisada indica que la forma elemental tiene coeficientes ≈28 % mayores que la
 * orgánica, y que el coeficiente tiroideo más alto corresponde a AMAD 5 µm y forma elemental.
 * Los valores de abajo RESPETAN esa relación pero son ilustrativos en magnitud.
 */
export const DOSIS_INHALACION_Sv_Bq: Record<'publico' | 'trabajador', Record<FormaYodo, number>> = {
  publico:     { organico: 1.5e-8, elemental: 1.9e-8, aerosol: 7.4e-9 }, // AMAD 1 µm
  trabajador:  { organico: 1.1e-8, elemental: 1.4e-8, aerosol: 5.3e-9 }, // AMAD 5 µm
};

export interface ExposicionInhalada {
  /** Concentración integrada en el tiempo por forma (Bq·h/m³). */
  integrado_Bq_h_m3: Record<FormaYodo, number>;
  /** Actividad inhalada total (Bq). */
  inhalado_Bq: number;
  /** Dosis efectiva comprometida (mSv). */
  dosis_mSv: number;
  /** Concentración máxima alcanzada, sumando formas (Bq/m³), y cuándo. */
  pico_Bq_m3: number;
  pico_t_h: number;
}

/**
 * Dosis por inhalación de quien está en el cuarto durante una ventana.
 *
 * `tasaRespiratoria_m3_h`: 1.2 m³/h es el valor de referencia de adulto en actividad ligera
 * [POR VERIFICAR contra ICRP]. `desde_h`/`hasta_h` acotan la ventana: un acompañante que entra
 * una hora al día no recibe lo mismo que el personal que entra a los 20 minutos.
 */
export function dosisPorInhalacion(
  serie: EstadoAire[],
  quien: 'publico' | 'trabajador',
  tasaRespiratoria_m3_h = 1.2,
  desde_h = 0,
  hasta_h = Infinity,
): ExposicionInhalada {
  const formas: FormaYodo[] = ['organico', 'elemental', 'aerosol'];
  const integrado = { organico: 0, elemental: 0, aerosol: 0 } as Record<FormaYodo, number>;
  let pico = 0;
  let picoT = 0;

  for (let i = 1; i < serie.length; i++) {
    const a = serie[i - 1];
    const b = serie[i];
    if (b.t_h <= desde_h || a.t_h >= hasta_h) continue;
    const dt = Math.min(b.t_h, hasta_h) - Math.max(a.t_h, desde_h);
    if (dt <= 0) continue;
    for (const f of formas) integrado[f] += ((a.concentracion[f] + b.concentracion[f]) / 2) * dt;
    if (b.total_Bq_m3 > pico) { pico = b.total_Bq_m3; picoT = b.t_h; }
  }

  const coef = DOSIS_INHALACION_Sv_Bq[quien];
  let inhalado = 0;
  let dosis_Sv = 0;
  for (const f of formas) {
    const bq = integrado[f] * tasaRespiratoria_m3_h;
    inhalado += bq;
    dosis_Sv += bq * coef[f];
  }
  return {
    integrado_Bq_h_m3: integrado,
    inhalado_Bq: inhalado,
    dosis_mSv: dosis_Sv * 1000,
    pico_Bq_m3: pico,
    pico_t_h: picoT,
  };
}

/**
 * Calibra `kEx_h` para que lo exhalado integrado sea una fracción dada de la actividad
 * ADMINISTRADA (0.002 a 0.003 según el modelo animal). Devuelve la constante en h⁻¹.
 *
 * Es lineal en kEx mientras la exhalación sea una perturbación pequeña del balance del cuerpo,
 * que es el caso con fracciones de 0.2-0.3 %: basta un cálculo y una regla de tres.
 */
export function calibrarKex(bio: ParametrosBiocinetica, fraccionObjetivo = 0.0025, horas = 7 * 24): number {
  const curva = simularBiocinetica(bio, horas, 0.02, 0);
  let integral = 0; // ∫ A_cuerpo dt, en MBq·h
  for (let i = 1; i < curva.length; i++) {
    const dt = curva[i].t_h - curva[i - 1].t_h;
    integral += ((enCuerpo(curva[i - 1]) + enCuerpo(curva[i])) / 2) * dt;
  }
  if (integral <= 0) return 0;
  return (fraccionObjetivo * bio.actividad_MBq) / integral;
}
