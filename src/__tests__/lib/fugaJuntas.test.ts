// Fuga por juntas con la tabla FDTD de onda completa (VITE_RF_JUNTAS_FDTD) — docs/RF-ONDA-COMPLETA-JUNTAS.md.
import { describe, expect, it } from 'vitest';
import tabla from '@/data/rf/fugaJuntasFDTD.json';
import { RF_JUNTAS_FDTD, RF_SIONNA_MEDICIONES } from '@/lib/featureFlags';
import { barrerasCuartoI131, ESCALA_CUARTO_I131_M_PX } from '@/lib/rf/ejemploCuartoI131';
import { paredesRFDesdePlano } from '@/lib/rf/mapaRF';
import { calcularCampo3D, crearEvaluadorNivel3D, huellaDeParedes, nivelEnPunto, type ParedRF3D } from '@/lib/rf/campoRF3D';
import { servicioPorId } from '@/lib/rf/bandasRF';
import { C0 } from '@/lib/rf/materialesRF';
import {
  aplicarJuntas, areaPasacables_m2, juntasEjemploCuartoI131, perdidaEquivalenteMuro_dB, sigmaJunta, sigmaTabla, tramosDeJuntas, type JuntaRF,
} from '@/lib/rf/fugaJuntas';

const esc = ESCALA_CUARTO_I131_M_PX;
const paredes: ParedRF3D[] = paredesRFDesdePlano({ barriers: barrerasCuartoI131() });
const h = huellaDeParedes(paredes);

function campoWifi(tope: number, interior = false) {
  const s = servicioPorId('wifi24')!;
  // AP en el pasillo (1 m al sur del muro sur) o dentro del cuarto, a 2.7 m.
  const e = interior
    ? { id: 'ap', nombre: 'AP', x: 200, y: 212, z_m: 2.7, pire_dBm: 20 }
    : { id: 'ap', nombre: 'AP', x: (h.x0 + h.x1) / 2, y: h.y1 + 1 / esc, z_m: 2.7, pire_dBm: 20 };
  const opts = { escala_m_px: esc, celda_m: 0.25, topeFugaConductor_dB: tope };
  const c = calcularCampo3D(s, paredes, { interiores: [e] }, opts);
  const ev = crearEvaluadorNivel3D(s, paredes, { interiores: [e] }, opts);
  return { c, ev };
}

describe('banderas', () => {
  it('RF_JUNTAS_FDTD y RF_SIONNA_MEDICIONES apagadas por omisión', () => {
    expect(RF_JUNTAS_FDTD).toBe(false);
    expect(RF_SIONNA_MEDICIONES).toBe(false);
  });
});

describe('tabla FDTD', () => {
  it('trae las 30 geometrías (rendija 2/10/50 mm y traslape 10/25/50 mm, gaps 1–10 mm)', () => {
    expect(tabla.casos).toHaveLength(30);
    expect(tabla.f_GHz).toContain(2.44);
    expect(tabla.f_GHz).toContain(5);
  });

  it('en un punto de la rejilla devuelve exactamente el valor de la tabla', () => {
    const caso = tabla.casos.find((c) => c.clave === 'rendija_g3_p50')!;
    const k = tabla.f_GHz.indexOf(2.44);
    const s = sigmaTabla('rendija', 3, 50, 2.44);
    expect(s.te).toBeCloseTo(caso.sigma_te_m[k], 10);
    expect(s.tm).toBeCloseTo(caso.sigma_tm_m[k], 10);
    expect(s.extrapolado).toBe(false);
  });

  it('interpola entre gaps (log-log) y marca lo que queda fuera del rango', () => {
    const a = sigmaTabla('rendija', 3, 2, 2.44).te, b = sigmaTabla('rendija', 4, 2, 2.44).te, c = sigmaTabla('rendija', 5, 2, 2.44).te;
    expect(b).toBeGreaterThan(a);
    expect(b).toBeLessThan(c);
    expect(sigmaTabla('rendija', 20, 2, 2.44).extrapolado).toBe(true);
    expect(sigmaTabla('traslape', 3, 25, 9).extrapolado).toBe(true);
  });

  it('ninguna rendija supera el máximo físico monomodo 2D λ/π (+15 %)', () => {
    for (const c of tabla.casos) c.sigma_te_m.forEach((v, k) => expect(v).toBeLessThanOrEqual(1.15 * C0 / (tabla.f_GHz[k] * 1e9) / Math.PI));
  });
});

describe('pasacables (analítico)', () => {
  it('tubo de 50 mm × 160 mm: bajo corte a 2.44 GHz (~74 dB sobre Bethe), abierto sobre 3.5 GHz, con cable = área geométrica', () => {
    const a = 0.025, k = (2 * Math.PI * 2.44e9) / C0;
    const bethe = (64 / (27 * Math.PI)) * k ** 4 * a ** 6;
    const lc = 1.706 * 0.05, fc = C0 / lc;
    const att = 8.686 * 0.16 * (2 * Math.PI / lc) * Math.sqrt(1 - (2.44e9 / fc) ** 2);
    expect(att).toBeGreaterThan(70);
    expect(areaPasacables_m2(50, 160, 2.44)).toBeCloseTo(bethe * 10 ** (-att / 10), 15);
    expect(areaPasacables_m2(50, 160, 5.5)).toBeGreaterThan(1e3 * areaPasacables_m2(50, 160, 2.44));
    expect(areaPasacables_m2(50, 160, 2.44, true)).toBeCloseTo(Math.PI * a * a, 10);
  });
});

describe('pérdida equivalente por muro', () => {
  it('−10·log10(ΣA_t / A)', () => {
    const j: JuntaRF = { id: 'r', nombre: 'r', paredId: 'i131-sur', tipo: 'rendija', a_m: 1, b_m: 1, z0_m: 0, z1_m: 2, gap_mm: 3, prof_mm: 50 };
    const A = sigmaJunta(j, 2.44).area_m2;
    expect(A).toBeCloseTo(2 * sigmaJunta(j, 2.44).sigmaPorMetro_m, 12);
    expect(perdidaEquivalenteMuro_dB([j], 12, 2.44)).toBeCloseTo(-10 * Math.log10(A / 12), 9);
  });

  it('puerta de ejemplo en el muro sur (12 m²): la fuga deja el muro muy por debajo del tope supuesto de 60 dB', () => {
    const L24 = perdidaEquivalenteMuro_dB(juntasEjemploCuartoI131().filter((j) => j.paredId === 'i131-sur'), 12, 2.44);
    const L5 = perdidaEquivalenteMuro_dB(juntasEjemploCuartoI131().filter((j) => j.paredId === 'i131-sur'), 12, 5.5);
    expect(L24).toBeGreaterThan(20);
    expect(L24).toBeLessThan(60);
    expect(L5).toBeLessThan(60);
  });
});

describe('corrección local en el mapa', () => {
  it('parte las juntas en tramos de ≤ 0.25 m sobre su muro, con la normal del muro', () => {
    const t = tramosDeJuntas(juntasEjemploCuartoI131(), paredes, esc, 2.44);
    const jamba = t.filter((x) => x.juntaId === 'puerta-jamba-izq');
    expect(jamba).toHaveLength(9); // 2.1 m / 0.25
    expect(jamba.every((x) => Math.abs(x.p.y - 325) < 1e-9 && Math.abs(x.p.x - (100 + 2.6 / esc)) < 1e-9)).toBe(true);
    expect(Math.abs(jamba[0].normal.y)).toBeCloseTo(1, 12);
    expect(t.filter((x) => x.juntaId === 'pasacables-este')).toHaveLength(1);
  });

  it('AP en el pasillo: la puerta sube el nivel dentro del cuarto (cerca más que lejos) y no cambia el pasillo', () => {
    const { c, ev } = campoWifi(200);
    const r = aplicarJuntas(c, ev, juntasEjemploCuartoI131(), paredes);
    const dentroCerca = [5.1, 6.0, 1.0] as const, dentroLejos = [2.6, 2.5, 1.0] as const, pasillo = [5.0, 7.2, 1.25] as const;
    const d = (p: readonly [number, number, number]) => nivelEnPunto({ ...c, nivel: r.nivel }, ...p) - nivelEnPunto(c, ...p);
    expect(d(dentroCerca)).toBeGreaterThan(20);
    expect(nivelEnPunto({ ...c, nivel: r.nivel }, ...dentroCerca)).toBeGreaterThan(nivelEnPunto({ ...c, nivel: r.nivel }, ...dentroLejos));
    expect(Math.abs(d(pasillo))).toBeLessThan(0.1);
    expect(r.celdasCorregidas).toBeGreaterThan(50);
    expect(r.incidente['puerta-jamba-izq']).toBeGreaterThan(-50);
  });

  it('es simétrica: con el AP dentro del cuarto, la fuga sale al pasillo', () => {
    const { c, ev } = campoWifi(200, true);
    const r = aplicarJuntas(c, ev, juntasEjemploCuartoI131(), paredes);
    const pasillo = [5.1, 7.0, 1.0] as const;
    expect(nivelEnPunto({ ...c, nivel: r.nivel }, ...pasillo) - nivelEnPunto(c, ...pasillo)).toBeGreaterThan(20);
  });

  it('sin juntas, el resultado es el mismo campo', () => {
    const { c, ev } = campoWifi(60);
    const r = aplicarJuntas(c, ev, [], paredes);
    expect(Array.from(r.nivel)).toEqual(Array.from(c.nivel));
  });
});
