import { describe, expect, it } from 'vitest';
import { HVL_TVL_I131_MM, transmisionTerapia } from './transmisionTerapia';
import { calculateDoseAtPoint } from './mallaNuclear';

describe('transmisión de banda ancha de I-131 (Archer, JACMP 2025)', () => {
  it('reproduce el HVL y el TVL de la Tabla 3 en plomo, concreto y acero (±5 %)', () => {
    for (const [mat, { hvl, tvl }] of Object.entries(HVL_TVL_I131_MM)) {
      const m = mat as 'lead' | 'concrete' | 'iron';
      expect(transmisionTerapia('I-131', m, hvl)).toBeGreaterThan(0.5 * 0.95);
      expect(transmisionTerapia('I-131', m, hvl)).toBeLessThan(0.5 * 1.05);
      expect(transmisionTerapia('I-131', m, tvl)).toBeGreaterThan(0.1 * 0.95);
      expect(transmisionTerapia('I-131', m, tvl)).toBeLessThan(0.1 * 1.05);
    }
  });

  it('es 1 sin espesor y decrece con el espesor', () => {
    expect(transmisionTerapia('I-131', 'lead', 0)).toBe(1);
    const a = transmisionTerapia('Lu-177', 'lead', 1);
    const b = transmisionTerapia('Lu-177', 'lead', 3);
    expect(b).toBeLessThan(a);
    expect(a).toBeLessThan(1);
  });

  it('la malla ya acredita el muro para I-131 (antes lo ignoraba)', () => {
    const fuentes = [{ x: 0, y: 0, activity_GBq: 3.7, nuclide: 'I-131', useTime_h: 1 }];
    const sin = calculateDoseAtPoint(2, 0, fuentes, []);
    const con = calculateDoseAtPoint(2, 0, fuentes, [{ name: 'muro', material: 'Pb', thickness_mm: 10.5, position_x: 1 }]);
    expect(con.sinDatosBandaAncha).toBe(false);
    expect(con.doseRate / sin.doseRate).toBeCloseTo(0.1, 1);
    const y90 = calculateDoseAtPoint(2, 0, [{ ...fuentes[0], nuclide: 'Y-90' }], [{ name: 'muro', material: 'Pb', thickness_mm: 5, position_x: 1 }]);
    expect(y90.sinDatosBandaAncha).toBe(true);
  });
});
