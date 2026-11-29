// Mapa RF 3D multi-señal: docs/MAPA-RF-3D.md. Bandera VITE_MAPA_RF_3D apagada por omisión.
import { describe, expect, it } from 'vitest';
import { MAPA_RF, MAPA_RF_3D } from '@/lib/featureFlags';
import { SERVICIOS_RF, servicioPorId, tablaAtenuacionPorBanda, fueraDeValidez, MUROS_REFERENCIA } from '@/lib/rf/bandasRF';
import { perdidaBarreraRF } from '@/lib/rf/materialesRF';
import {
  alturasPorOmision, calcularCampo3D, cobertura, corteHorizontal, cruceEnPlanta, nivelEnPunto, type ParedRF3D,
} from '@/lib/rf/campoRF3D';
import { paredesRFDesdePlano, fspl_dB } from '@/lib/rf/mapaRF';
import {
  ajustarVariograma, conectarEscaner, crearKriging, fusionarMediciones, gammaExp, idw, parsearCSVMediciones, parsearMensajeEscaner, type Medicion,
} from '@/lib/rf/fusionMediciones';
import { planoEjemploCompleto } from '@/lib/ejemploGuiado';

const ESC = 0.01; // m/px
const pared = (id: string, x1: number, y1: number, x2: number, y2: number, material: string, espesor_mm: number): ParedRF3D => ({
  id, nombre: id, x1, y1, x2, y2, origenEspesor: 'manual', barrera: { capas: [{ material, espesor_mm }] },
});
/** Cuarto de 4 × 5 m (px 0..400 × 0..500), muros de concreto de 200 mm; el muro este es de tablaroca. */
const cuarto = (esteMaterial = 'yeso', esteEsp = 12.7): ParedRF3D[] => [
  pared('n', 0, 0, 400, 0, 'concreto', 200), pared('s', 0, 500, 400, 500, 'concreto', 200),
  pared('o', 0, 0, 0, 500, 'concreto', 200), pared('e', 400, 0, 400, 500, esteMaterial, esteEsp),
];

describe('banderas', () => {
  it('VITE_MAPA_RF_3D está apagada por omisión e independiente de VITE_MAPA_RF', () => {
    expect(MAPA_RF_3D).toBe(false);
    expect(MAPA_RF).toBe(false);
  });
});

describe('catálogo de servicios', () => {
  it('cubre celular 700/850/1900/AWS/2500/3500, Wi-Fi 2.4/5/6, BLE, WMTS (2), DAS y TV UHF', () => {
    const ids = SERVICIOS_RF.map((s) => s.id);
    for (const id of ['lte700', 'lte850', 'lte1900', 'lteaws', 'lte2500', 'nr3500', 'wifi24', 'wifi5', 'wifi6', 'ble', 'wmts608', 'wmts14', 'das', 'tvuhf']) expect(ids).toContain(id);
    expect(servicioPorId('tvuhf')!.rango_MHz).toEqual([470, 608]);
    expect(servicioPorId('wmts608')!.rango_MHz).toEqual([608, 614]);
    for (const s of SERVICIOS_RF) expect(s.f_MHz).toBeGreaterThanOrEqual(s.rango_MHz[0]);
  });

  it('la atenuación del concreto crece con la frecuencia; la tablaroca es casi transparente en todas', () => {
    const tabla = tablaAtenuacionPorBanda();
    const conc = tabla.find((f) => f.muro === 'concreto150')!.celdas;
    const a700 = conc.find((c) => c.servicio === 'lte700')!.perdida_dB, a3500 = conc.find((c) => c.servicio === 'nr3500')!.perdida_dB;
    const a6 = conc.find((c) => c.servicio === 'wifi6')!.perdida_dB;
    expect(a3500).toBeGreaterThan(a700);
    expect(a6).toBeGreaterThan(a3500);
    expect(conc.find((c) => c.servicio === 'lte700')!.extrapolado).toBe(true); // P.2040 concreto: 1–100 GHz
    expect(conc.find((c) => c.servicio === 'wifi5')!.extrapolado).toBe(false);
    for (const c of tabla.find((f) => f.muro === 'tablaroca')!.celdas) expect(c.perdida_dB).toBeLessThan(3);
    for (const c of tabla.find((f) => f.muro === 'plomo2')!.celdas) expect(c.limitadaPorFuga).toBe(true);
    expect(MUROS_REFERENCIA.length).toBeGreaterThanOrEqual(6);
  });

  it('validez de ITU-R P.2040: concreto < 1 GHz extrapolado, madera no', () => {
    expect(fueraDeValidez('concreto', 0.611)).toBe(true);
    expect(fueraDeValidez('madera', 0.611)).toBe(false);
    expect(fueraDeValidez('plomo', 0.5)).toBe(false);
  });
});

describe('geometría 3D', () => {
  it('cruce en planta: parámetro sobre el rayo', () => {
    expect(cruceEnPlanta({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: -1 }, { x: 5, y: 1 })).toBeCloseTo(0.5, 6);
    expect(cruceEnPlanta({ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 5, y: -1 }, { x: 5, y: 1 })).toBeNull();
  });

  it('alturas por omisión de 0.25 m al plafón − 0.25 m cada 0.5 m', () => {
    expect(alturasPorOmision(3)).toEqual([0.25, 0.75, 1.25, 1.75, 2.25, 2.75]);
  });

  it('emisor interior sin muros entre medio: espacio libre exacto en 3D', () => {
    const s = servicioPorId('wifi5')!;
    const c = calcularCampo3D(s, cuarto(), { interiores: [{ id: 'ap', nombre: 'AP', x: 200, y: 250, z_m: 2.5, pire_dBm: 20 }] }, { escala_m_px: ESC, alturas_m: [1, 2.5] });
    const v = nivelEnPunto(c, 3.125, 2.5, 2.5); // celda centrada a 1.125 m del AP, misma altura
    expect(v).toBeCloseTo(20 - fspl_dB(1.125, 5.5), 0);
  });

  it('la pared alta bloquea a todas las alturas; una mampara de 1.2 m sólo bajo su altura', () => {
    const s = servicioPorId('wifi24')!;
    const mampara: ParedRF3D = { ...pared('m', 200, 0, 200, 500, 'concreto', 200), altura_m: 1.2 };
    const c = calcularCampo3D(s, [...cuarto(), mampara], { interiores: [{ id: 'ap', nombre: 'AP', x: 100, y: 250, z_m: 1.5, pire_dBm: 20 }] }, { escala_m_px: ESC, alturas_m: [0.5, 1.5], celda_m: 0.5 });
    const bajo = nivelEnPunto(c, 3, 2.5, 0.5), alto = nivelEnPunto(c, 3, 2.5, 1.5);
    const lConc = perdidaBarreraRF({ capas: [{ material: 'concreto', espesor_mm: 200 }] }, { f_GHz: 2.437 }).total_dB;
    expect(alto - bajo).toBeGreaterThan(lConc - 2);
  });

  it('exterior: entra por el muro de tablaroca (este) mucho mejor que por el concreto (oeste)', () => {
    const s = servicioPorId('nr3500')!;
    const este = calcularCampo3D(s, cuarto(), { exteriores: [{ id: 'bs', nombre: 'BS', azimut_deg: 90, elevacion_deg: 0, nivelFachada_dBm: -80 }] }, { escala_m_px: ESC, alturas_m: [1.5] });
    const oeste = calcularCampo3D(s, cuarto(), { exteriores: [{ id: 'bs', nombre: 'BS', azimut_deg: 270, elevacion_deg: 0, nivelFachada_dBm: -80 }] }, { escala_m_px: ESC, alturas_m: [1.5] });
    const pE = nivelEnPunto(este, 2, 2.5, 1.5), pO = nivelEnPunto(oeste, 2, 2.5, 1.5);
    expect(pE).toBeGreaterThan(pO + 10);
    expect(pE).toBeGreaterThan(-84);
  });

  it('exterior con elevación alta entra por la losa del techo y la losa más gruesa atenúa más', () => {
    const s = servicioPorId('lte700')!;
    const opc = (mm: number) => ({ escala_m_px: ESC, alturas_m: [1.5], envolvente: { techo_m: 3, losaTecho: { capas: [{ material: 'concreto', espesor_mm: mm }] }, losaPiso: null } });
    const e = { exteriores: [{ id: 'bs', nombre: 'BS', azimut_deg: 0, elevacion_deg: 80, nivelFachada_dBm: -70 }] };
    const delgada = nivelEnPunto(calcularCampo3D(s, cuarto(), e, opc(100)), 2, 2.5, 1.5);
    const gruesa = nivelEnPunto(calcularCampo3D(s, cuarto(), e, opc(300)), 2, 2.5, 1.5);
    expect(delgada).toBeGreaterThan(gruesa + 3);
  });

  it('700 MHz atraviesa el concreto mejor que 3.5 GHz (misma fachada)', () => {
    const ext = { exteriores: [{ id: 'bs', nombre: 'BS', azimut_deg: 270, elevacion_deg: 0, nivelFachada_dBm: -75 }] };
    const a = nivelEnPunto(calcularCampo3D(servicioPorId('lte700')!, cuarto(), ext, { escala_m_px: ESC, alturas_m: [1.5] }), 2, 2.5, 1.5);
    const b = nivelEnPunto(calcularCampo3D(servicioPorId('nr3500')!, cuarto(), ext, { escala_m_px: ESC, alturas_m: [1.5] }), 2, 2.5, 1.5);
    expect(a).toBeGreaterThan(b + 5);
  });

  it('corte horizontal interpola entre niveles; cobertura suma 1', () => {
    const c = calcularCampo3D(servicioPorId('ble')!, cuarto(), { interiores: [{ id: 'g', nombre: 'G', x: 200, y: 600, z_m: 2.7, pire_dBm: 0 }] }, { escala_m_px: ESC });
    const a = corteHorizontal(c, 0.25), b = corteHorizontal(c, 0.75), m = corteHorizontal(c, 0.5);
    expect(m[100]).toBeCloseTo((a[100] + b[100]) / 2, 4);
    const cv = cobertura(c.nivel, c.umbral_dBm, c.margen_dB);
    expect(cv.buena + cv.marginal + cv.sinServicio).toBeCloseTo(1, 6);
  });

  it('sobre el plano de «Guíame» corre para todas las capas sin tocar el plano', () => {
    const plano = planoEjemploCompleto();
    const antes = JSON.stringify(plano);
    const paredes = paredesRFDesdePlano(plano);
    for (const s of SERVICIOS_RF) {
      const c = calcularCampo3D(s, paredes, s.tipoEmisor === 'interior'
        ? { interiores: [{ id: 'e', nombre: 'e', x: 300, y: 340, z_m: 2.7, pire_dBm: s.pire_dBm ?? 0 }] }
        : { exteriores: [{ id: 'e', nombre: 'e', azimut_deg: 45, elevacion_deg: 5, nivelFachada_dBm: s.nivelFachada_dBm ?? -80 }] }, { escala_m_px: plano.scale_m_per_pixel });
      expect(c.nivel.every(Number.isFinite)).toBe(true);
    }
    expect(JSON.stringify(plano)).toBe(antes);
  });
});

describe('mediciones y fusión', () => {
  it('CSV con encabezado, «;» y columna de servicio; líneas malas se reportan', () => {
    const { mediciones, errores } = parsearCSVMediciones('x_m;y_m;z_m;rssi_dBm;servicio\n1;2;1;-70;ble\n1.5;2;1;abc;ble\n2;2;;-72;ble');
    expect(mediciones).toHaveLength(2);
    expect(mediciones[1].z_m).toBe(1);
    expect(mediciones[0].servicio).toBe('ble');
    expect(errores).toHaveLength(1);
  });

  it('CSV sin encabezado y mensajes JSON del escáner', () => {
    expect(parsearCSVMediciones('1,2,1,-60\n2,3,1.5,-65').mediciones).toHaveLength(2);
    expect(parsearMensajeEscaner('{"x":1,"y":2,"z":1,"rssi":-61,"servicio":"wifi5"}')[0]).toMatchObject({ x_m: 1, rssi_dBm: -61, servicio: 'wifi5' });
    expect(parsearMensajeEscaner('[{"x":1,"y":2,"rssi":-61},{"x":2,"y":2,"rssi":-62}]')).toHaveLength(2);
    expect(parsearMensajeEscaner('no es json')).toHaveLength(0);
  });

  it('IDW: exacto en el punto, 0 fuera del radio', () => {
    const pts = [{ x: 0, y: 0, z: 0, v: 5 }, { x: 2, y: 0, z: 0, v: -5 }];
    expect(idw(pts, { x: 0, y: 0, z: 0 })).toBe(5);
    expect(idw(pts, { x: 1, y: 0, z: 0 }, { radio_m: 3 })).toBeCloseTo(0, 6);
    expect(idw(pts, { x: 50, y: 0, z: 0 })).toBe(0);
  });

  it('kriging: interpola exacto y la validación dejando uno fuera (Dubrule) coincide con el cálculo explícito', () => {
    const pts = Array.from({ length: 12 }, (_, i) => ({ x: (i % 4) * 1.1, y: Math.floor(i / 4) * 0.9, z: 1, v: Math.sin(i) * 4 }));
    const v = { nugget: 0.2, meseta: 8, alcance_m: 3 };
    const k = crearKriging(pts, v);
    expect(k.estimar(pts[5])).toBeCloseTo(pts[5].v, 6);
    expect(k.varianza(pts[5])).toBeLessThan(1e-6);
    const sinCinco = crearKriging(pts.filter((_, i) => i !== 5), v);
    expect(k.errorLOO[5]).toBeCloseTo(pts[5].v - sinCinco.estimar(pts[5]), 6);
    expect(gammaExp(0, v)).toBe(0);
  });

  it('variograma ajustado: meseta del orden de la varianza y alcance positivo', () => {
    const pts = Array.from({ length: 40 }, (_, i) => ({ x: (i % 8) * 0.5, y: Math.floor(i / 8) * 0.5, z: 1, v: (i % 8) * 0.8 }));
    const v = ajustarVariograma(pts);
    expect(v.alcance_m).toBeGreaterThan(0);
    expect(v.meseta).toBeGreaterThan(0);
  });

  it('fusión: corrige un sesgo de −6 dB y baja el error frente al modelo', () => {
    const s = servicioPorId('wifi5')!;
    const c = calcularCampo3D(s, cuarto(), { interiores: [{ id: 'ap', nombre: 'AP', x: 200, y: 600, z_m: 2.7, pire_dBm: 23 }] }, { escala_m_px: ESC, alturas_m: [1, 2] });
    const med: Medicion[] = [];
    for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) {
      const x = 0.4 + i * 0.6, y = 0.4 + j * 0.8;
      med.push({ x_m: x, y_m: y, z_m: 1, rssi_dBm: nivelEnPunto(c, x, y, 1) - 6 + ((i * 7 + j * 3) % 5 - 2) * 0.3, servicio: 'wifi5' });
    }
    for (const metodo of ['kriging', 'idw'] as const) {
      const r = fusionarMediciones(c, med, metodo);
      expect(r.sesgo_dB).toBeCloseTo(-6, 0);
      expect(r.rmseModelo_dB).toBeGreaterThan(5);
      expect(r.rmseFusionLOO_dB).toBeLessThan(2);
      expect(nivelEnPunto(c, 2, 2.5, 1, r.nivel) - nivelEnPunto(c, 2, 2.5, 1)).toBeLessThan(-4);
    }
  });

  it('fusión filtra por servicio y avisa si no hay mediciones', () => {
    const c = calcularCampo3D(servicioPorId('ble')!, cuarto(), { interiores: [{ id: 'g', nombre: 'G', x: 200, y: 600, z_m: 2.7, pire_dBm: 0 }] }, { escala_m_px: ESC });
    expect(() => fusionarMediciones(c, [{ x_m: 1, y_m: 1, z_m: 1, rssi_dBm: -70, servicio: 'wifi5' }])).toThrow(/No hay mediciones/);
  });

  it('WebSocket: recibe lotes de un escáner simulado y rechaza URLs que no son ws', () => {
    const estados: string[] = [];
    const recibidos: Medicion[] = [];
    class WSFalso {
      onopen: (() => void) | null = null; onmessage: ((e: { data: string }) => void) | null = null; onclose: (() => void) | null = null; onerror: (() => void) | null = null;
      constructor(public url: string) { WSFalso.ultimo = this; }
      static ultimo: WSFalso;
      close() { this.onclose?.(); }
    }
    const cerrar = conectarEscaner('ws://localhost:8765', (m) => recibidos.push(...m), (e) => estados.push(e), WSFalso as unknown as typeof WebSocket);
    WSFalso.ultimo.onopen?.();
    WSFalso.ultimo.onmessage?.({ data: '{"x":1,"y":1,"z":1,"rssi":-70}' });
    WSFalso.ultimo.onmessage?.({ data: '2,1,1,-72\n3,1,1,-75' });
    cerrar();
    expect(recibidos).toHaveLength(3);
    expect(estados).toEqual(['conectando', 'abierto', 'cerrado']);
    const e2: string[] = [];
    conectarEscaner('http://x', () => {}, (e) => e2.push(e), WSFalso as unknown as typeof WebSocket);
    expect(e2).toEqual(['error']);
  });
});
