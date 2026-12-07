import { describe, expect, it } from 'vitest';
import { animarYodo, CUARTO_EJEMPLO } from './animacionYodo';
import { BIOCINETICA_ABLACION } from './biocineticaYodo';

describe('animación de 7 días del I-131 (tarea 125)', () => {
  const a = animarYodo(BIOCINETICA_ABLACION, { ...CUARTO_EJEMPLO, nx: 12, ny: 12, cadaH: 6 });
  it('cubre 7 días por omisión, con un cuadro cada 6 h y el último en 168 h', () => {
    expect(a.dias).toBe(7);
    expect(a.cuadros[0].t_h).toBe(0);
    expect(a.cuadros[a.cuadros.length - 1].t_h).toBeCloseTo(168, 6);
    expect(a.cuadros.length).toBe(29);
    expect(a.cuadros[0].tasa.length).toBe(144);
  });
  it('la tasa junto a la cama baja con los días y la dosis acumulada sólo sube', () => {
    const silla = a.cuadros.map((c) => c.puntos[0]);
    expect(silla[silla.length - 1].tasa).toBeLessThan(silla[0].tasa / 10);
    for (let i = 1; i < silla.length; i++) expect(silla[i].acumulada).toBeGreaterThanOrEqual(silla[i - 1].acumulada);
  });
  it('tasa a 1 m al inicio = Γ·A/d² (todo en el estómago, a 1 m de la silla)', () => {
    // fuente en el abdomen (-1.5, 0); silla en (-0.5, 0): d = 1 m; Γ(I-131) = 0.0595 μSv·m²/(MBq·h)
    expect(a.cuadros[0].puntos[0].tasa).toBeCloseTo(0.0595 * 3700, 6);
  });
  it('las excretas pasan al sanitario: su actividad crece el primer día', () => {
    const c24 = a.cuadros.find((c) => Math.abs(c.t_h - 24) < 1e-6)!;
    expect(c24.excretas_MBq).toBeGreaterThan(a.cuadros[0].excretas_MBq);
    expect(c24.cuerpo_MBq).toBeLessThan(3700 / 2);
  });
  it('15 días en casos especiales', () => {
    const b = animarYodo(BIOCINETICA_ABLACION, { ...CUARTO_EJEMPLO, nx: 2, ny: 2, cadaH: 24, caso: 'dialisis' });
    expect(b.dias).toBe(15);
    expect(b.cuadros[b.cuadros.length - 1].t_h).toBeCloseTo(360, 6);
  });
  it('rechaza mallas o pasos inválidos', () => {
    expect(() => animarYodo(BIOCINETICA_ABLACION, { ...CUARTO_EJEMPLO, nx: 1 })).toThrow();
    expect(() => animarYodo(BIOCINETICA_ABLACION, { ...CUARTO_EJEMPLO, cadaH: 0 })).toThrow();
  });
});
