// Mapa RF (Bluetooth LE 2.4 GHz), versión 1: docs/MAPA-RF.md. Bandera VITE_MAPA_RF apagada por omisión.
import { describe, expect, it } from 'vitest';
import {
  MATERIALES_RF, atenuacionInterna_dB_m, perdidaBarreraRF, perdidaConductor_dB, perdidaDielectricos_dB,
  perdidaRejillaVarilla_dB, profundidadPiel_m, materialRFDeCodigo,
} from '@/lib/rf/materialesRF';
import {
  calcularMapaRF, fspl_dB, paredesRFDesdePlano, perdidaTrayecto_dB, seCruzan, zonaPorOmision, ENLACE_POR_OMISION,
  DOSIS_ELECTRONICA_POR_OMISION, type ParedRF,
} from '@/lib/rf/mapaRF';
import {
  densidadCritica_m3, dosisAcumulada_Gy, ionizacionAire, nivelTID, tasaDosisPuntual_uGy_h, UMBRAL_TID,
} from '@/lib/rf/radiacionYSenal';
import { MAPA_RF } from '@/lib/featureFlags';
import { planoEjemploCompleto } from '@/lib/ejemploGuiado';

describe('bandera', () => {
  it('VITE_MAPA_RF está apagada por omisión', () => {
    expect(MAPA_RF).toBe(false);
  });
});

describe('materiales a 2.44 GHz (ITU-R P.2040-3, Schelkunoff, Marcuvitz)', () => {
  it('espacio libre a 1 m ≈ 40.2 dB', () => {
    expect(fspl_dB(1)).toBeCloseTo(40.2, 1);
  });

  it('concreto: ≈ 0.66 dB/cm interno; 200 mm entre 12 y 20 dB', () => {
    expect(atenuacionInterna_dB_m(MATERIALES_RF.concreto) / 100).toBeGreaterThan(0.6);
    expect(atenuacionInterna_dB_m(MATERIALES_RF.concreto) / 100).toBeLessThan(0.72);
    const L = perdidaDielectricos_dB([{ material: 'concreto', espesor_mm: 200 }]);
    expect(L).toBeGreaterThan(12);
    expect(L).toBeLessThan(20);
  });

  it('tablaroca de 12.7 mm < 1.5 dB; madera de 40 mm < 3 dB', () => {
    expect(perdidaDielectricos_dB([{ material: 'yeso', espesor_mm: 12.7 }])).toBeLessThan(1.5);
    expect(perdidaDielectricos_dB([{ material: 'madera', espesor_mm: 40 }])).toBeLessThan(3);
  });

  it('vidrio plomado de 10 mm es casi transparente (< 5 dB): es dieléctrico, no metal', () => {
    const L = perdidaDielectricos_dB([{ material: 'vidrio_plomado', espesor_mm: 10 }]);
    expect(L).toBeGreaterThan(0);
    expect(L).toBeLessThan(5);
  });

  it('agua: ≈ 3 dB/cm (profundidad de penetración de 1.4 cm a 2.45 GHz)', () => {
    const porCm = atenuacionInterna_dB_m(MATERIALES_RF.agua) / 100;
    expect(porCm).toBeGreaterThan(2.7);
    expect(porCm).toBeLessThan(3.4);
  });

  it('plomo: δ ≈ 4.7 µm; 1 mm > 1 000 dB intrínsecos, la barrera queda en el tope de fuga', () => {
    expect(profundidadPiel_m(4.8e6) * 1e6).toBeCloseTo(4.69, 1);
    expect(perdidaConductor_dB(4.8e6, 1).total_dB).toBeGreaterThan(1000);
    const p = perdidaBarreraRF({ capas: [{ material: 'yeso', espesor_mm: 12.7 }, { material: 'plomo', espesor_mm: 1 }, { material: 'yeso', espesor_mm: 12.7 }] });
    expect(p.limitadaPorFuga).toBe(true);
    expect(p.total_dB).toBe(60);
    expect(perdidaBarreraRF({ capas: [{ material: 'plomo', espesor_mm: 1 }] }, { topeFugaConductor_dB: 40 }).total_dB).toBe(40);
  });

  it('varilla: más densa = más pérdida; separación ≥ λ = transparente', () => {
    const s100 = perdidaRejillaVarilla_dB(100, 12);
    const s50 = perdidaRejillaVarilla_dB(50, 12);
    expect(s100).toBeGreaterThan(0.5);
    expect(s100).toBeLessThan(3);
    expect(s50).toBeGreaterThan(s100 + 5);
    expect(perdidaRejillaVarilla_dB(200, 12)).toBe(0);
  });

  it('códigos de RadShield → material RF', () => {
    expect(materialRFDeCodigo('PB')).toBe('plomo');
    expect(materialRFDeCodigo('LEADGLASS')).toBe('vidrio_plomado');
    expect(materialRFDeCodigo('CONCRETE235')).toBe('concreto');
    expect(materialRFDeCodigo('GYPSUM')).toBe('yeso');
    expect(materialRFDeCodigo('STEEL')).toBe('acero');
  });
});

describe('radiación del paciente frente a la señal', () => {
  it('la ionización del aire por I-131 queda ≥ 10¹³ veces bajo la densidad crítica de 2.4 GHz', () => {
    expect(densidadCritica_m3()).toBeGreaterThan(7e16);
    expect(densidadCritica_m3()).toBeLessThan(7.6e16);
    // 7.4 GBq a 0.3 m (≈ 4.7 mGy/h): muy por encima de cualquier punto del cuarto lejos de la cama.
    const tasa = tasaDosisPuntual_uGy_h(7400, 0.3);
    expect(tasa).toBeCloseTo(4687, -1);
    const ion = ionizacionAire(tasa);
    expect(ion.electronesLibres_m3).toBeGreaterThan(1e3);
    expect(ion.electronesLibres_m3).toBeLessThan(1e4);
    expect(ion.fraccionCritica).toBeLessThan(1e-13);
    expect(ion.atenuacionPlasma_dB_m).toBeLessThan(1e-12);
  });

  it('dosis en la electrónica: dispositivo a 30 cm ≈ 0.3 Gy en 72 h; incluso a 5 cm queda bajo la falla COTS', () => {
    const { actividad_MBq, estancia_h, t12Efectiva_h } = DOSIS_ELECTRONICA_POR_OMISION;
    const a30 = dosisAcumulada_Gy(tasaDosisPuntual_uGy_h(actividad_MBq, 0.3), estancia_h, t12Efectiva_h);
    expect(a30).toBeGreaterThan(0.25);
    expect(a30).toBeLessThan(0.35);
    expect(nivelTID(a30)).toBe('sin-efecto');
    const a5 = dosisAcumulada_Gy(tasaDosisPuntual_uGy_h(actividad_MBq, 0.05), estancia_h, t12Efectiva_h);
    expect(a5).toBeLessThan(UMBRAL_TID.fallaCOTS_Gy / 10);
    expect(nivelTID(250)).toBe('riesgo');
  });
});

describe('modelo multi-pared sobre la planta', () => {
  const esc = 0.02; // m/px, como «Guíame»
  const muro = (id: string, x1: number, y1: number, x2: number, y2: number, capas: ParedRF['barrera']['capas']): ParedRF => ({ id, nombre: id, x1, y1, x2, y2, barrera: { capas }, origenEspesor: 'manual' });

  it('cruce de segmentos', () => {
    expect(seCruzan({ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }, { x: 10, y: 0 })).toBe(true);
    expect(seCruzan({ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 5, y: 0 }, { x: 5, y: 10 })).toBe(false);
  });

  it('una pared de concreto suma su pérdida al trayecto', () => {
    const w = muro('w', 100, 0, 100, 200, [{ material: 'concreto', espesor_mm: 200 }]);
    const libre = perdidaTrayecto_dB({ x: 50, y: 100 }, { x: 150, y: 100 }, [], esc, ENLACE_POR_OMISION).total_dB;
    const conMuro = perdidaTrayecto_dB({ x: 50, y: 100 }, { x: 150, y: 100 }, [w], esc, ENLACE_POR_OMISION);
    expect(libre).toBeCloseTo(fspl_dB(2), 5);
    expect(conMuro.paredes).toEqual(['w']);
    expect(conMuro.total_dB - libre).toBeCloseTo(perdidaDielectricos_dB([{ material: 'concreto', espesor_mm: 200 }]), 5);
  });

  it('cuarto plomado: zona muerta afuera, gateway exterior sin margen → repetidor interior de menor dosis', () => {
    const pb = [{ material: 'yeso', espesor_mm: 12.7 }, { material: 'plomo', espesor_mm: 6 }, { material: 'yeso', espesor_mm: 12.7 }];
    // Cuarto de 4 × 4 m (200 × 200 px) con paredes plomadas.
    const paredes = [
      muro('n', 0, 0, 200, 0, pb), muro('s', 0, 200, 200, 200, pb), muro('o', 0, 0, 0, 200, pb), muro('e', 200, 0, 200, 200, pb),
    ];
    const zona = zonaPorOmision(paredes);
    const m = calcularMapaRF(paredes, [{ id: 'cama', nombre: 'Cama', x: 60, y: 100 }], {
      escala_m_px: esc, celda_m: 0.25, zonaControlada: zona, dosis: DOSIS_ELECTRONICA_POR_OMISION,
    });
    expect(m.zonasMuertas.length).toBeGreaterThan(0);
    expect(m.gateway).not.toBeNull();
    expect(m.gateway!.dentroZona).toBe(false);
    expect(m.gateway!.margen_dB).toBeLessThan(0); // 60 dB de fuga: afuera no hay enlace
    expect(m.repetidorInterior).not.toBeNull();
    expect(m.repetidorInterior!.dentroZona).toBe(true);
    expect(m.repetidorInterior!.margen_dB).toBeGreaterThanOrEqual(ENLACE_POR_OMISION.margen_dB);
    // El repetidor busca el rincón lejos de la cama (menor dosis a su electrónica).
    expect(m.repetidorInterior!.x).toBeGreaterThan(150);
    expect(m.repetidorInterior!.nivelTID).toBe('sin-efecto');
  });

  it('ventana de vidrio plomado: el mejor punto exterior queda frente a la ventana', () => {
    const pb = [{ material: 'plomo', espesor_mm: 6 }];
    const vidrio = [{ material: 'vidrio_plomado', espesor_mm: 12 }];
    const paredes = [
      muro('n', 0, 0, 200, 0, pb), muro('s', 0, 200, 200, 200, pb), muro('o', 0, 0, 0, 200, pb),
      muro('e1', 200, 0, 200, 80, pb), muro('ventana', 200, 80, 200, 120, vidrio), muro('e2', 200, 120, 200, 200, pb),
    ];
    const m = calcularMapaRF(paredes, [{ id: 'cama', nombre: 'Cama', x: 100, y: 100 }], {
      escala_m_px: esc, celda_m: 0.25, zonaControlada: zonaPorOmision(paredes),
    });
    expect(m.gateway!.x).toBeGreaterThan(200);
    expect(Math.abs(m.gateway!.y - 100)).toBeLessThan(40);
    expect(m.gateway!.margen_dB).toBeGreaterThan(ENLACE_POR_OMISION.margen_dB);
    expect(m.repetidorInterior).toBeNull();
  });

  it('corre sobre el plano de «Guíame» sin tocar el plano (sólo lee la geometría)', () => {
    const plano = planoEjemploCompleto();
    const copia = JSON.stringify(plano);
    const paredes = paredesRFDesdePlano(plano);
    expect(paredes).toHaveLength(7);
    expect(paredes.every((p) => p.barrera.capas[0].material === 'concreto')).toBe(true);
    const m = calcularMapaRF(paredes, plano.sources.map((s) => ({ id: s.id, nombre: s.name, x: s.x, y: s.y })), {
      escala_m_px: plano.scale_m_per_pixel, celda_m: 0.5, zonaControlada: zonaPorOmision(paredes),
    });
    expect(m.nx * m.ny).toBeGreaterThan(0);
    expect(m.puntosCalientes.length).toBeGreaterThan(0);
    expect(JSON.stringify(plano)).toBe(copia);
  });
});
