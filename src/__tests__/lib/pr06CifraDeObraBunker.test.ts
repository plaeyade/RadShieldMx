/**
 * PR-06 (auditoría de protección radiológica, 31-12-2026) — ninguna cifra de obra de un búnker de
 * teleterapia sale sin declarar la energía.
 *
 * Antes de este cambio `calculateBarrierCost(region, material, area, espesor)` devolvía una cifra en
 * pesos con cuatro números y nada más: sin energía del acelerador, sin juntas de mortero, sin
 * traslape, sin control de densidad pieza a pieza y sin decir si estaban evaluados el laberinto, la
 * puerta y los neutrones. Reproducción con el código anterior:
 *
 *   calculateBarrierCost('Mexico', 'concreto_ordinario', 100, 1.2)
 *     → { total_cost: 456000, cost_per_m2: 4560, currency: 'MXN' }
 *
 * Una cifra de obra limpia, sin una sola declaración detrás.
 *
 * Ahora el parámetro `contexto` es obligatorio y, para teleterapia, el tipo exige la declaración;
 * sin lo que NCRP 151 §5-6 pide antes de cotizar la cifra queda bloqueada, y si falta laberinto,
 * puerta o neutrones a ≥ 10 MV sale marcada como incompleta.
 *
 * Este PR NO rediseña ningún búnker ni cambia un solo precio: el cálculo sigue siendo
 * área × espesor × precio del material.
 */
import { describe, expect, it } from 'vitest';
import { calculateBarrierCost } from '@/lib/costDatabase';
import {
  ENERGIA_LINAC_MAX_MV,
  ENERGIA_LINAC_MIN_MV,
  cifraDeObra,
  revisarDeclaracionBunker,
  type DeclaracionBunkerTeleterapia,
} from '@/lib/cifraDeObra';
import { ENERGIA_NEUTRONES_MIN_MV } from '@/lib/shieldingMath';

/** Declaración que sí alcanza para cotizar un búnker de 6 MV (sin neutrones). */
const declaracion6MV: DeclaracionBunkerTeleterapia = {
  energia_MV: 6,
  resolucionJunta: 'junta_traslapada',
  traslape_mm: 65,
  controlDensidadPorPieza: true,
};

describe('PR-06 · la energía es obligatoria', () => {
  it('sin energía declarada no hay cifra de obra', () => {
    const r = calculateBarrierCost('Mexico', 'concreto_ordinario', 100, 1.2, {
      modalidad: 'teleterapia',
      declaracion: { resolucionJunta: 'concreto_colado' },
    });
    expect(r.entregada).toBe(false);
    if (r.entregada) return;
    expect(r.motivo).toMatch(/BLOQUEADA/);
    expect(r.bloqueantes.some((x) => /SIN DECLARAR/.test(x) && /Energía/.test(x))).toBe(true);
    // No hay número por ningún lado.
    expect(Object.keys(r)).not.toContain('total_cost');
  });

  it('una energía absurda tampoco pasa', () => {
    for (const energia_MV of [0, -6, 1, 40, Number.NaN, Number.POSITIVE_INFINITY]) {
      const rev = revisarDeclaracionBunker({ energia_MV, resolucionJunta: 'concreto_colado' });
      expect(rev.entregable).toBe(false);
      expect(rev.energia_MV).toBeNull();
    }
    expect(revisarDeclaracionBunker({ energia_MV: ENERGIA_LINAC_MIN_MV, resolucionJunta: 'concreto_colado' }).energia_MV).toBe(ENERGIA_LINAC_MIN_MV);
    expect(revisarDeclaracionBunker({ energia_MV: ENERGIA_LINAC_MAX_MV, resolucionJunta: 'concreto_colado' }).energia_MV).toBe(ENERGIA_LINAC_MAX_MV);
  });
});

describe('PR-06 · juntas, traslape y control de densidad (NCRP 151 §5)', () => {
  it('sin declarar la junta no hay cifra', () => {
    const rev = revisarDeclaracionBunker({ energia_MV: 6 });
    expect(rev.entregable).toBe(false);
    expect(rev.bloqueantes.some((x) => /Juntas SIN DECLARAR/.test(x))).toBe(true);
    expect(rev.bloqueantes.some((x) => /concreto colado/.test(x))).toBe(true);
  });

  it('junta a hueso bloquea', () => {
    const rev = revisarDeclaracionBunker({ energia_MV: 6, resolucionJunta: 'junta_a_hueso', controlDensidadPorPieza: true });
    expect(rev.entregable).toBe(false);
    expect(rev.bloqueantes.some((x) => /camino de fuga/.test(x))).toBe(true);
  });

  it('junta traslapada sin traslape declarado bloquea', () => {
    const rev = revisarDeclaracionBunker({ energia_MV: 6, resolucionJunta: 'junta_traslapada', controlDensidadPorPieza: true });
    expect(rev.entregable).toBe(false);
    expect(rev.bloqueantes.some((x) => /SIN traslape/.test(x))).toBe(true);
  });

  it('mampostería sin control de densidad pieza a pieza bloquea', () => {
    const rev = revisarDeclaracionBunker({ energia_MV: 6, resolucionJunta: 'junta_traslapada', traslape_mm: 65 });
    expect(rev.entregable).toBe(false);
    expect(rev.bloqueantes.some((x) => /Control de densidad pieza a pieza/.test(x))).toBe(true);
  });

  it('concreto colado no necesita traslape ni control por pieza (es el supuesto del §5)', () => {
    const rev = revisarDeclaracionBunker({ energia_MV: 6, resolucionJunta: 'concreto_colado' });
    expect(rev.entregable).toBe(true);
    expect(rev.bloqueantes).toEqual([]);
  });
});

describe('PR-06 · laberinto, puerta y neutrones marcan la cifra como incompleta', () => {
  it('a 18 MV sin memoria de neutrones, laberinto ni puerta la cifra sale INCOMPLETA', () => {
    const r = calculateBarrierCost('Mexico', 'concreto_ordinario', 100, 1.2, {
      modalidad: 'teleterapia',
      declaracion: { ...declaracion6MV, energia_MV: 18 },
    });
    expect(r.entregada).toBe(true);
    if (!r.entregada) return;
    expect(r.completa).toBe(false);
    expect(r.noCubre).toHaveLength(3);
    expect(r.noCubre.some((x) => /neutrones/i.test(x))).toBe(true);
    expect(r.noCubre.some((x) => /Laberinto/.test(x))).toBe(true);
    expect(r.noCubre.some((x) => /Puerta/.test(x))).toBe(true);
    expect(r.leyenda).toMatch(/CIFRA INCOMPLETA \(18 MV\)/);
    expect(r.leyenda).toMatch(/No puede presentarse como el costo del búnker/);
  });

  it(`el umbral es ${ENERGIA_NEUTRONES_MIN_MV} MV INCLUSIVE, el mismo del repositorio`, () => {
    const a9 = revisarDeclaracionBunker({ ...declaracion6MV, energia_MV: ENERGIA_NEUTRONES_MIN_MV - 1 });
    const a10 = revisarDeclaracionBunker({ ...declaracion6MV, energia_MV: ENERGIA_NEUTRONES_MIN_MV });
    expect(a9.exigeNeutrones).toBe(false);
    expect(a9.noCubre).toEqual([]);
    expect(a10.exigeNeutrones).toBe(true);
    expect(a10.noCubre).toHaveLength(3);
  });

  it('con los tres renglones evaluados la cifra sale completa y sin leyenda', () => {
    const r = calculateBarrierCost('Mexico', 'concreto_ordinario', 100, 1.2, {
      modalidad: 'teleterapia',
      declaracion: {
        ...declaracion6MV, energia_MV: 18,
        memoriaNeutrones: true, laberintoEvaluado: true, puertaEvaluada: true,
      },
    });
    expect(r.entregada).toBe(true);
    if (!r.entregada) return;
    expect(r.completa).toBe(true);
    expect(r.noCubre).toEqual([]);
    expect(r.leyenda).toBeNull();
  });
});

describe('PR-06 · la aritmética del costo no cambia', () => {
  it('con la declaración completa da el mismo número de siempre: área × espesor × precio', () => {
    const r = calculateBarrierCost('Mexico', 'concreto_ordinario', 100, 1.2, {
      modalidad: 'teleterapia', declaracion: declaracion6MV,
    });
    expect(r.entregada).toBe(true);
    if (!r.entregada) return;
    // concreto ordinario en México: 3 800 MXN/m³ · (100 m² × 1.2 m) = 456 000 MXN
    expect(r.total_cost).toBe(3800 * 100 * 1.2);
    expect(r.cost_per_m2).toBe((3800 * 100 * 1.2) / 100);
    expect(r.currency).toBe('MXN');
  });

  it('fuera de teleterapia el comportamiento es el de antes', () => {
    const r = calculateBarrierCost('Mexico', 'plomo_laminado', 10, 0.01, { modalidad: 'no_teleterapia' });
    expect(r.entregada).toBe(true);
    if (!r.entregada) return;
    expect(r.total_cost).toBe(285000 * 10 * 0.01);
    expect(r.completa).toBe(true);
    expect(r.leyenda).toBeNull();
  });

  it('región o material desconocidos siguen sin dar cifra', () => {
    expect(calculateBarrierCost('Narnia', 'concreto_ordinario', 10, 1, { modalidad: 'no_teleterapia' }).entregada).toBe(false);
    expect(calculateBarrierCost('Mexico', 'unobtainium', 10, 1, { modalidad: 'no_teleterapia' }).entregada).toBe(false);
  });

  it('ningún precio del catálogo cambia', () => {
    const r = calculateBarrierCost('Mexico', 'concreto_baritado', 1, 1, { modalidad: 'no_teleterapia' });
    expect(r.entregada).toBe(true);
    if (!r.entregada) return;
    expect(r.total_cost).toBe(18500);
  });
});

describe('PR-06 · cifraDeObra() es el único punto de salida', () => {
  it('bloquea aunque le entreguen un costo ya calculado', () => {
    const r = cifraDeObra({ total_cost: 20_870_000, cost_per_m2: 1, currency: 'MXN' }, {
      modalidad: 'teleterapia',
      declaracion: { resolucionJunta: 'concreto_colado' }, // sin energía
    });
    expect(r.entregada).toBe(false);
    if (r.entregada) return;
    expect(r.bloqueantes.length).toBeGreaterThan(0);
    expect(r.referencias).toContain('NCRP 151 §5');
    expect(r.referencias).toContain('NCRP 151 §6');
  });
});
