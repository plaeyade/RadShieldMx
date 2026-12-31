/**
 * PR-08 (auditoría de protección radiológica, 31-12-2026) — toda franja sin blindaje exige
 * justificación geométrica escrita.
 *
 * El hallazgo: siete muros de cuartos de hospitalización se proyectaron con el blindaje arrancando
 * a 0.60 m del piso, con una «franja sin blindaje de 0.00 a 0.60 m» y sin una sola línea que
 * justificara por geometría por qué ahí no hace falta blindar. La práctica normativa es blindar del
 * piso a por lo menos 2.1 m sobre el piso del área protegida (NCRP 147 §4.3; NCRP 151 §4).
 *
 * El modelo ni siquiera podía expresar la franja: `Barrier` no tenía extensión vertical, así que no
 * había nada que el motor pudiera revisar y la franja no aparecía en ningún aviso. Reproducción con
 * el código anterior: `coberturaVerticalEfectiva` no existía y una barrera con
 * `alturaInicioBlindaje_m: 0.6` no producía aviso alguno.
 *
 * El mecanismo es el de PR-07 (`factorOcupacionEfectivo`, ya fusionado en el PR #110): el
 * apartamiento del criterio normativo no se aplica por omisión, exige justificación escrita de al
 * menos `JUSTIFICACION_MINIMA_CARACTERES`, y sin ella el aviso es de error.
 *
 * Este PR NO reclasifica ningún muro de ningún proyecto guardado: sin extensión vertical declarada
 * el comportamiento es idéntico al de antes. Asignar la extensión real a cada muro es del ESR.
 */
import { describe, expect, it } from 'vitest';
import {
  ALTURA_ARRANQUE_NORMATIVA_M,
  ALTURA_BLINDAJE_MIN_M,
  coberturaVerticalEfectiva,
} from '@/lib/coberturaVerticalBarrera';
import { JUSTIFICACION_MINIMA_CARACTERES } from '@/lib/ncrpOccupancy';
import { ALTURA_OCUPACION_MAX_M } from '@/lib/shieldingMath';
import type { Barrier } from '@/types/radshield';
import { coberturaVerticalDeBarrera } from '@/lib/motorProyecto';

/** Justificación de longitud suficiente, del tipo que el aviso pide. */
const JUSTIFICACION = 'Ángulo fuente → franja → ocupación vecina calculado a 0.0, 0.5, 1.0 y 1.7 m: la losa de entrepiso intercepta la línea directa en toda la franja.';

describe('PR-08 · el criterio normativo', () => {
  it('es del piso a 2.1 m', () => {
    expect(ALTURA_ARRANQUE_NORMATIVA_M).toBe(0);
    expect(ALTURA_BLINDAJE_MIN_M).toBe(2.1);
  });
});

describe('PR-08 · sin extensión vertical declarada nada cambia', () => {
  it('una barrera sin alturas no produce aviso (ningún proyecto guardado se reclasifica)', () => {
    const r = coberturaVerticalEfectiva({ name: 'Muro de prueba' });
    expect(r.declarada).toBe(false);
    expect(r.aviso).toBeNull();
    expect(r.rechazado).toBe(false);
    expect(r.cubreDePisoAMinimo).toBe(true);
  });
});

describe('PR-08 · franja sin justificación escrita', () => {
  const muro = { name: 'Muro con franja', alturaInicioBlindaje_m: 0.6, alturaFinBlindaje_m: 2.4 };

  it('se marca como rechazada y el aviso es de error', () => {
    const r = coberturaVerticalEfectiva(muro);
    expect(r.declarada).toBe(true);
    expect(r.rechazado).toBe(true);
    expect(r.justificacion).toBeNull();
    expect(r.cubreDePisoAMinimo).toBe(false);
    expect(r.franjaInferior_m).toBeCloseTo(0.6, 10);
    expect(r.franjaSuperior_m).toBe(0);
  });

  it('el aviso nombra la franja, la altura ocupada y qué hay que documentar', () => {
    const r = coberturaVerticalEfectiva(muro);
    expect(r.aviso).toMatch(/franja sin blindaje de 0\.00 a 0\.60 m/);
    expect(r.aviso).toMatch(/SIN justificación geométrica escrita/);
    expect(r.aviso).toMatch(new RegExp(`0–${ALTURA_OCUPACION_MAX_M} m`));
    expect(r.aviso).toMatch(/acostada o sentada/);
    expect(r.aviso).toMatch(/ángulo fuente → franja → ocupación vecina/i);
    expect(r.aviso).toMatch(/El espesor del muro NO cubre la franja/);
    expect(r.referencias).toContain('NCRP 147 §4.3');
  });

  it('una justificación demasiado corta no cuenta', () => {
    const corta = 'x'.repeat(JUSTIFICACION_MINIMA_CARACTERES - 1);
    const r = coberturaVerticalEfectiva({ ...muro, franjaSinBlindajeJustificacion: corta });
    expect(r.rechazado).toBe(true);
    expect(r.justificacion).toBeNull();
  });

  it('espacios en blanco no son justificación', () => {
    const r = coberturaVerticalEfectiva({ ...muro, franjaSinBlindajeJustificacion: '                               ' });
    expect(r.rechazado).toBe(true);
  });
});

describe('PR-08 · franja con justificación escrita', () => {
  it('se acepta y queda constancia de cuál es', () => {
    const r = coberturaVerticalEfectiva({
      name: 'Muro justificado',
      alturaInicioBlindaje_m: 0.6,
      alturaFinBlindaje_m: 2.4,
      franjaSinBlindajeJustificacion: JUSTIFICACION,
    });
    expect(r.rechazado).toBe(false);
    expect(r.justificacion).toBe(JUSTIFICACION);
    expect(r.aviso).toContain(JUSTIFICACION);
    expect(r.aviso).toMatch(/justificación geométrica documentada/);
    // Aun justificada, la franja sigue informándose: no desaparece del expediente.
    expect(r.franjaInferior_m).toBeCloseTo(0.6, 10);
    expect(r.cubreDePisoAMinimo).toBe(false);
  });
});

describe('PR-08 · blindaje conforme', () => {
  it('de piso a 2.1 m exactos: sin aviso', () => {
    const r = coberturaVerticalEfectiva({ name: 'Muro conforme', alturaInicioBlindaje_m: 0, alturaFinBlindaje_m: 2.1 });
    expect(r.declarada).toBe(true);
    expect(r.cubreDePisoAMinimo).toBe(true);
    expect(r.rechazado).toBe(false);
    expect(r.aviso).toBeNull();
  });

  it('de piso a 2.4 m: sin aviso (pasarse no es falta)', () => {
    const r = coberturaVerticalEfectiva({ alturaInicioBlindaje_m: 0, alturaFinBlindaje_m: 2.4 });
    expect(r.cubreDePisoAMinimo).toBe(true);
    expect(r.aviso).toBeNull();
  });

  it('un remate por debajo de 2.1 m también es franja y también exige justificación', () => {
    const r = coberturaVerticalEfectiva({ name: 'Muro bajo', alturaInicioBlindaje_m: 0, alturaFinBlindaje_m: 2.0 });
    expect(r.rechazado).toBe(true);
    expect(r.franjaSuperior_m).toBeCloseTo(0.1, 10);
    expect(r.aviso).toMatch(/franja sin blindaje de 2\.00 a 2\.10 m/);
    // La franja superior no está en la altura ocupada: el aviso no habla de persona acostada.
    expect(r.franjaInferiorEnAlturaOcupada).toBe(false);
    expect(r.aviso).not.toMatch(/acostada o sentada/);
  });

  it('franja de 5 mm o menos no se marca (redondeo de captura del plano)', () => {
    const r = coberturaVerticalEfectiva({ alturaInicioBlindaje_m: 0.004, alturaFinBlindaje_m: 2.1 });
    expect(r.cubreDePisoAMinimo).toBe(true);
    expect(r.aviso).toBeNull();
  });
});

describe('PR-08 · extensión incoherente', () => {
  it('un remate por debajo del arranque se marca y no se interpreta', () => {
    const r = coberturaVerticalEfectiva({ name: 'Muro raro', alturaInicioBlindaje_m: 2.0, alturaFinBlindaje_m: 0.6 });
    expect(r.rechazado).toBe(true);
    expect(r.aviso).toMatch(/Extensión vertical incoherente/);
    expect(r.aviso).toMatch(/Revise la captura del plano/);
  });
});

describe('PR-08 · las dos franjas a la vez', () => {
  it('se informan las dos y la inferior manda el texto de altura ocupada', () => {
    const r = coberturaVerticalEfectiva({ name: 'Muro doble', alturaInicioBlindaje_m: 0.6, alturaFinBlindaje_m: 2.0 });
    expect(r.franjaInferior_m).toBeCloseTo(0.6, 10);
    expect(r.franjaSuperior_m).toBeCloseTo(0.1, 10);
    expect(r.aviso).toMatch(/franja sin blindaje de 0\.00 a 0\.60 m/);
    expect(r.aviso).toMatch(/franja sin blindaje de 2\.00 a 2\.10 m/);
    expect(r.franjaInferiorEnAlturaOcupada).toBe(true);
    expect(r.rechazado).toBe(true);
  });
});

describe('PR-08 · el mismo patrón que el factor de ocupación de PR-07', () => {
  it('usa el mismo umbral de justificación escrita', () => {
    expect(JUSTIFICACION_MINIMA_CARACTERES).toBe(20);
    const justa = 'a'.repeat(JUSTIFICACION_MINIMA_CARACTERES);
    const r = coberturaVerticalEfectiva({ alturaInicioBlindaje_m: 0.6, alturaFinBlindaje_m: 2.1, franjaSinBlindajeJustificacion: justa });
    expect(r.rechazado).toBe(false);
  });
});

describe('PR-08 · los campos viven en el tipo Barrier y llegan al motor', () => {
  /** Barrera real del proyecto, con la extensión vertical declarada. */
  const barrera: Barrier = {
    id: 'b-pr08', x1: 0, y1: 0, x2: 100, y2: 0, name: 'Muro de cuarto',
    barrierType: 'nuclear', useFactor: 1, occupancyFactor: 1,
    designGoal_mSv_per_wk: 0.02, materialCode: 'CONCRETE235',
    alturaInicioBlindaje_m: 0.6,
    alturaFinBlindaje_m: 2.0,
  };

  it('una Barrier con franja y sin justificación se rechaza', () => {
    const r = coberturaVerticalEfectiva(barrera);
    expect(r.declarada).toBe(true);
    expect(r.rechazado).toBe(true);
    expect(r.aviso).toMatch(/Muro de cuarto/);
  });

  it('la misma Barrier con justificación escrita se acepta', () => {
    const r = coberturaVerticalEfectiva({ ...barrera, franjaSinBlindajeJustificacion: JUSTIFICACION });
    expect(r.rechazado).toBe(false);
    expect(r.justificacion).toBe(JUSTIFICACION);
  });

  it('el motor ve la misma cobertura que el módulo (accesor de `calcularUna`)', () => {
    // `calcularUna` emite el aviso en el campo `franjaSinBlindaje` con
    // `severity: rechazado ? 'error' : 'warning'`, igual que PR-07 con `occupancyFactor`.
    const delMotor = coberturaVerticalDeBarrera(barrera);
    expect(delMotor).toEqual(coberturaVerticalEfectiva(barrera));
    expect(delMotor.rechazado).toBe(true);
    expect(delMotor.aviso).not.toBeNull();
  });

  it('una barrera sin extensión vertical no le da nada que avisar al motor', () => {
    const { alturaInicioBlindaje_m: _i, alturaFinBlindaje_m: _f, ...sinAlturas } = barrera;
    const delMotor = coberturaVerticalDeBarrera(sinAlturas);
    expect(delMotor.declarada).toBe(false);
    expect(delMotor.aviso).toBeNull();
    expect(delMotor.rechazado).toBe(false);
  });
});
