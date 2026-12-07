import { describe, expect, it } from 'vitest';
import { BIOCINETICA_ABLACION, T_FISICA_I131_H, enCuerpo, fuentesDelInstante, simularBiocinetica } from './biocineticaYodo';

const corregida = (e: { t_h: number }, a: number) => a * Math.exp((Math.LN2 / T_FISICA_I131_H) * e.t_h);

describe('biocinética del I-131 (tarea 125)', () => {
  const tray = simularBiocinetica(BIOCINETICA_ABLACION, 7 * 24);
  it('conserva la actividad corregida por decaimiento', () => {
    for (const e of tray) {
      const total = enCuerpo(e) + e.orina + e.heces;
      expect(corregida(e, total)).toBeCloseTo(BIOCINETICA_ABLACION.actividad_MBq, 0);
    }
  });
  it('tras ablación la mayor parte se va por orina en 2 días y el cuerpo baja a < 20 %', () => {
    const e48 = tray.find((e) => Math.abs(e.t_h - 48) < 1e-6)!;
    const fOrina = corregida(e48, e48.orina) / BIOCINETICA_ABLACION.actividad_MBq;
    expect(fOrina).toBeGreaterThan(0.6);
    expect(enCuerpo(e48) / BIOCINETICA_ABLACION.actividad_MBq).toBeLessThan(0.2);
  });
  it('las heces son una vía menor y tardía', () => {
    const e24 = tray.find((e) => Math.abs(e.t_h - 24) < 1e-6)!;
    const fin = tray[tray.length - 1];
    expect(corregida(fin, fin.heces) / BIOCINETICA_ABLACION.actividad_MBq).toBeLessThan(0.1);
    expect(e24.heces).toBeLessThan(fin.heces * Math.exp((Math.LN2 / T_FISICA_I131_H) * (fin.t_h - 24)));
  });
  it('las fuentes del instante suman lo que hay en el cuarto', () => {
    const e = tray[24];
    const pos = { cuello: { x: 1, y: 2 }, abdomen: { x: 1, y: 2.4 }, pelvis: { x: 1, y: 2.7 }, sanitario: { x: 3, y: 4 }, tanque: { x: 3, y: 6 } };
    const f = fuentesDelInstante(e, pos);
    const suma = f.reduce((s, x) => s + x.activity_GBq * 1000, 0);
    expect(suma).toBeCloseTo(enCuerpo(e) + e.orina + e.heces, 6);
  });
  it('sin tanque, lo descargado al drenaje municipal sale del cuarto (sólo queda el residuo del sanitario)', () => {
    const e = tray[48];
    const pos = { cuello: { x: 1, y: 2 }, abdomen: { x: 1, y: 2.4 }, pelvis: { x: 1, y: 2.7 }, sanitario: { x: 3, y: 4 }, tanque: null };
    const f = fuentesDelInstante(e, pos, 0.9);
    const enSanitario = f.find((s) => s.x === 3 && s.y === 4)!.activity_GBq * 1000;
    expect(enSanitario).toBeCloseTo(0.1 * (e.orina + e.heces), 6);
  });
});

import { horizonteDias } from './biocineticaYodo';
describe('horizonte de simulación', () => {
  it('7 días por omisión; 15 o 30 sólo en casos especiales', () => {
    expect(horizonteDias()).toBe(7);
    expect(horizonteDias('dialisis')).toBe(15);
    expect(horizonteDias('lactancia', 30)).toBe(30);
  });
});
