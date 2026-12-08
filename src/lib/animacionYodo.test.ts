import { describe, expect, it } from 'vitest';
import { animarYodo, cruza, CUARTO_EJEMPLO, transmisionMuros } from './animacionYodo';
import { transmisionTerapia } from './transmisionTerapia';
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

describe('muros del cuarto en la animación (S71, 08-12-2026)', () => {
  const sin = animarYodo(BIOCINETICA_ABLACION, { ...CUARTO_EJEMPLO, muros: [], nx: 8, ny: 8, cadaH: 24 });
  const con = animarYodo(BIOCINETICA_ABLACION, { ...CUARTO_EJEMPLO, nx: 8, ny: 8, cadaH: 24 });
  const idx = (n: string) => CUARTO_EJEMPLO.puntos.findIndex((q) => q.nombre === n);

  it('la malla cubre el cuarto más el margen', () => {
    expect(con.zona).toEqual({ x0: -4.5, x1: 4.5, y0: -4.5, y1: 4.5 });
    expect(con.muroSinDatos).toBe(false);
  });
  it('dentro del cuarto, sin muro de por medio, la tasa no cambia', () => {
    const k = idx('Silla del acompañante (1 m)');
    expect(con.cuadros[0].puntos[k].tasa).toBeCloseTo(sin.cuadros[0].puntos[k].tasa, 9);
  });
  it('detrás del muro oeste (150 mm de concreto) la tasa baja por la transmisión de Archer', () => {
    const k = idx('Cuarto vecino (oeste)');
    const r = con.cuadros[0].puntos[k].tasa / sin.cuadros[0].puntos[k].tasa;
    // al inicio todo está en el cuerpo (cama): un solo muro cruzado → r = B(150 mm concreto)
    expect(r).toBeCloseTo(transmisionTerapia('I-131', 'concrete', 150), 6);
    expect(r).toBeLessThan(0.2);
  });
  it('en el pasillo, la puerta plomada atenúa y la dosis acumulada es menor', () => {
    const k = idx('Pasillo, tras la puerta');
    const ultimo = con.cuadros.length - 1;
    expect(con.cuadros[0].puntos[k].tasa).toBeLessThan(sin.cuadros[0].puntos[k].tasa);
    expect(con.cuadros[ultimo].puntos[k].acumulada).toBeLessThan(sin.cuadros[ultimo].puntos[k].acumulada);
  });
  it('cruce de segmentos y material sin datos', () => {
    expect(cruza(0, 0, 2, 0, 1, -1, 1, 1)).toBe(true);
    expect(cruza(0, 0, 0.5, 0, 1, -1, 1, 1)).toBe(false);
    expect(cruza(0, 0, 2, 0, 0, 1, 2, 1)).toBe(false); // paralelos
    const m = transmisionMuros('I-131', 0, 0, 2, 0, [
      { nombre: 'x', x0: 1, y0: -1, x1: 1, y1: 1, material: 'madera', espesor_mm: 50 },
    ]);
    expect(m).toEqual({ t: 1, sinDatos: true });
  });
  it('rechaza margen negativo', () => {
    expect(() => animarYodo(BIOCINETICA_ABLACION, { ...CUARTO_EJEMPLO, margen_m: -1 })).toThrow();
  });
});
