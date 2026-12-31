/**
 * Prueba de regresión del hallazgo PR-07 (alto, confirmado) de la auditoría de protección
 * radiológica del 31-12-2026.
 *
 * `ncrpOccupancy.ts` asignaba T = 1/20 al perfil «Tienda / Comercial» y al de «Calle pública /
 * Banqueta», que además llevaba «Playground» entre sus usos típicos. La Tabla 4.1 de NCRP 147
 * reserva 1/20 a baños públicos, almacenes y exteriores con asientos; un local comercial vecino
 * ocupado por su personal toda la jornada es «occupied space in nearby buildings» (T = 1) y un
 * área de juego infantil está entre las áreas plenamente ocupadas (T = 1). Sólo se baja a 1/5 con
 * justificación documentada.
 *
 * Importa porque los dos muros críticos del proyecto colindan con negocios ocupados: el error vale
 * log10(20) = 1.3 décadas de espesor, y es la palanca que vuelve críticos PR-01 y PR-02.
 *
 * Ninguna prueba de este archivo toca una cifra de material (TVL, densidad): sólo factores de
 * ocupación y la exigencia de justificación.
 */
import { describe, expect, it } from 'vitest';
import {
  NCRP_OCCUPANCY_PROFILES,
  factorOcupacionEfectivo,
  perfilOcupacion,
  suggestOccupancyProfile,
} from '@/lib/ncrpOccupancy';
import { factorOcupacionDeBarrera } from '@/lib/motorProyecto';
import { espesorTerapiaGP } from '@/lib/terapiaEspectroGP';
import { P_NO_CONTROLADA_mSv_semana } from '@/lib/limitesDosis';
import type { Barrier } from '@/types/radshield';

const barrera = (extra: Partial<Barrier>): Barrier => ({
  id: 'b1', x1: 0, y1: 0, x2: 100, y2: 0,
  name: 'Muro Norte',
  barrierType: 'secondary',
  useFactor: 1,
  occupancyFactor: 1,
  designGoal_mSv_per_wk: P_NO_CONTROLADA_mSv_semana,
  materialCode: 'NIPOL500',
  ...extra,
});

// --- Los valores de la Tabla 4.1 -------------------------------------------------------------

it('PR-07: el local comercial vecino lleva T = 1, no 1/20', () => {
  const tienda = perfilOcupacion('store');
  expect(tienda.occupancyFactor).toBe(1.0);
  expect(tienda.occupancyFactorNCRP147).toBe(1.0);
  expect(tienda.ncrpReference).toContain('NCRP 147 Table 4.1');
  expect(tienda.ncrpReference).toContain('T=1');
});

it('PR-07: la calle / banqueta lleva T = 1 y ya no arrastra «Playground»', () => {
  const calle = perfilOcupacion('public_street');
  expect(calle.occupancyFactor).toBe(1.0);
  expect(calle.typicalUse.join(' ').toLowerCase()).not.toContain('playground');
  expect(calle.ncrpReference).toContain('NCRP 147 Table 4.1');
});

it('PR-07: el área de juego infantil tiene perfil propio con T = 1', () => {
  const juego = perfilOcupacion('playground');
  expect(juego.occupancyFactor).toBe(1.0);
  expect(juego.typicalUse.join(' ').toLowerCase()).toContain('playground');
  expect(juego.ncrpReference).toContain('NCRP 147 Table 4.1');
});

it('PR-07: ningún perfil de área ocupada por personas queda por debajo de 1/5', () => {
  for (const id of ['store', 'public_street', 'playground', 'office', 'control_room', 'patient_room']) {
    expect(perfilOcupacion(id).occupancyFactor).toBeGreaterThanOrEqual(0.2);
  }
});

it('PR-07: los muros vecinos a negocios se clasifican como local ocupado', () => {
  for (const nombre of ['Muro Este - spa vecino', 'Muro Norte - negocio vecino', 'Muro comercial']) {
    expect(suggestOccupancyProfile(nombre).occupancyFactor).toBe(1.0);
  }
  expect(suggestOccupancyProfile('Muro al área de juegos').id).toBe('playground');
});

// --- La justificación escrita es obligatoria ---------------------------------------------------

it('PR-07: un T menor que el de la Tabla 4.1 SIN justificación no se aplica', () => {
  const r = factorOcupacionEfectivo(perfilOcupacion('store'), 0.05, undefined);
  expect(r.T).toBe(1.0);
  expect(r.rechazado).toBe(true);
  expect(r.aviso).toContain('NCRP 147 Tabla 4.1');
});

it('PR-07: una justificación vacía o de relleno tampoco basta', () => {
  for (const motivo of ['', '   ', 'poca gente']) {
    expect(factorOcupacionEfectivo(perfilOcupacion('store'), 0.2, motivo).T).toBe(1.0);
  }
});

it('PR-07: con justificación escrita sí se admite 1/5, y nunca menos', () => {
  const motivo = 'Local con rotación de clientes: 2 h/día de ocupación medida en bitácora de aforo.';
  const aceptado = factorOcupacionEfectivo(perfilOcupacion('store'), 0.2, motivo);
  expect(aceptado.T).toBe(0.2);
  expect(aceptado.rechazado).toBe(false);
  const topado = factorOcupacionEfectivo(perfilOcupacion('store'), 0.05, motivo);
  expect(topado.T).toBe(0.2);
  expect(topado.rechazado).toBe(true);
});

it('PR-07: el motor exige la justificación en la barrera', () => {
  const sin = factorOcupacionDeBarrera(barrera({ occupancyProfileId: 'store', occupancyFactor: 0.05 }));
  expect(sin.T).toBe(1.0);
  expect(sin.aviso).not.toBeNull();
  const con = factorOcupacionDeBarrera(barrera({
    occupancyProfileId: 'store',
    occupancyFactor: 0.2,
    occupancyJustification: 'Tienda con aforo medido: personal 2 h/día, sin puestos fijos junto al muro.',
  }));
  expect(con.T).toBe(0.2);
  expect(con.rechazado).toBe(false);
});

it('PR-07: T fuera de (0, 1] se repliega a 1 (comportamiento previo, conservador)', () => {
  for (const T of [0, -1, 1.5, Number.NaN]) {
    expect(factorOcupacionDeBarrera(barrera({ occupancyFactor: T })).T).toBe(1);
  }
  // Sin perfil declarado, un T válido pasa tal cual: no se rompe ningún proyecto existente.
  expect(factorOcupacionDeBarrera(barrera({ occupancyFactor: 0.025 })).T).toBe(0.025);
});

// --- El efecto en el espesor requerido ---------------------------------------------------------

describe('PR-07: el error valía 1.3 décadas de espesor en los muros afectados', () => {
  /** Carga de trabajo de la auditoría §2.2: 688 650 µSv·m²/año en 50 semanas. */
  const KERMA_M2 = 688650 / 1000 / 50;
  const P = P_NO_CONTROLADA_mSv_semana;
  const D_M = 1.21; // muro crítico de la auditoría §2.3

  it.each([
    ['TD-500', { code: 'NIPOL500', density: 5.0 }, 130, 212],
    ['TD-350', { code: 'NIPOL350', density: 3.5 }, 186, 303],
    ['TD-250 (equivalencia másica)', { code: 'TD250', density: 2.5 }, 260, 424],
  ])('%s: de T=1/20 a T=1 el espesor sube ~%s → ~%s mm', (_n, mat, esperado20, esperado1) => {
    const K = KERMA_M2 / D_M ** 2;
    const t20 = espesorTerapiaGP('I131', K, P / 0.05, mat).espesor_mm;
    const t1 = espesorTerapiaGP('I131', K, P / 1.0, mat).espesor_mm;
    expect(t20).toBeCloseTo(esperado20 as number, -1);
    expect(t1).toBeCloseTo(esperado1 as number, -1);
    // El incremento es exactamente log10(20) = 1.301 décadas, independiente de K y de la distancia.
    expect((t1 - t20) / Math.log10(20)).toBeCloseTo((t1 - t20) / 1.30103, 6);
    expect(t1 / t20).toBeGreaterThan(1.5);
  });
});

it('PR-07: el catálogo no perdió ningún perfil y todos citan NCRP 147', () => {
  expect(NCRP_OCCUPANCY_PROFILES.length).toBe(13);
  for (const p of NCRP_OCCUPANCY_PROFILES) expect(p.ncrpReference).toContain('NCRP 147');
});
