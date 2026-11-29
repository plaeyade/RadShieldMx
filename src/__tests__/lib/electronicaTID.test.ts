import { describe, expect, it } from 'vitest';
import {
  EQUIPOS_CUARTO_I131, PARAMETROS_TID_POR_OMISION, UMBRALES_COMPONENTE, barrerasGammaDesdeParedes, calcularCampoTID, colorLog,
  corteTID, dosisAnual_Gy, estadoRF, evaluarEquipo, evaluarTID, factorIntegracion_Gy_por_uGy_h, imagenCorteTID, marcasLeyendaTID,
  posicionLog, semividaEfectiva_h, transmisionBlindaje,
} from '@/lib/rf/electronicaTID';
import { barrerasCuartoI131, ESCALA_CUARTO_I131_M_PX, PACIENTE_CUARTO_I131 } from '@/lib/rf/ejemploCuartoI131';
import { paredesRFDesdePlano } from '@/lib/rf/mapaRF';

const P = PARAMETROS_TID_POR_OMISION;
const sinBio = { ...P, t12Biologico_h: Infinity };

describe('electronicaTID — física', () => {
  it('semivida efectiva: 1/Tef = 1/Tf + 1/Tb; sin biológica = física', () => {
    expect(semividaEfectiva_h(192.6, 24)).toBeCloseTo(1 / (1 / 192.6 + 1 / 24), 6);
    expect(semividaEfectiva_h(192.6, Infinity)).toBe(192.6);
  });
  it('reproduce la tabla del informe del 28-11 (0.3 m, 7.4 GBq, 72 h, 100 pacientes, sólo físico ≈ 30 Gy/año)', () => {
    // Ḋ0 = 0.057·7400/0.09 = 4 687 µGy/h; ∫72 h con T½ = 8.02 d ≈ 0.30 Gy por paciente.
    const porPaciente = (0.057 * 7400) / 0.09 * factorIntegracion_Gy_por_uGy_h(sinBio);
    expect(porPaciente).toBeGreaterThan(0.28);
    expect(porPaciente).toBeLessThan(0.32);
    expect(dosisAnual_Gy(0.3, 1, sinBio)).toBeCloseTo(porPaciente * 100, 6);
    // Con T½ biológica de 24 h la dosis baja ~2.4 veces.
    expect(dosisAnual_Gy(0.3, 1, P) / dosisAnual_Gy(0.3, 1, sinBio)).toBeLessThan(0.5);
  });
  it('inverso del cuadrado y transmisión', () => {
    expect(dosisAnual_Gy(2, 1, P) / dosisAnual_Gy(1, 1, P)).toBeCloseTo(0.25, 6);
    expect(dosisAnual_Gy(1, 0.1, P) / dosisAnual_Gy(1, 1, P)).toBeCloseTo(0.1, 6);
  });
});

describe('electronicaTID — blindaje con el motor de dosis', () => {
  const barreras = barrerasCuartoI131();
  it('sin muro de por medio la transmisión es 1; tras concreto 150 + Pb 10 mm cae más de 10 veces', () => {
    const dentro = transmisionBlindaje(barreras, PACIENTE_CUARTO_I131, { x: 250, y: 212 }, ESCALA_CUARTO_I131_M_PX, P.A0_MBq);
    const pasillo = transmisionBlindaje(barreras, PACIENTE_CUARTO_I131, { x: 200, y: 375 }, ESCALA_CUARTO_I131_M_PX, P.A0_MBq);
    expect(dentro).toBeCloseTo(1, 6);
    expect(pasillo).toBeLessThan(0.1);
    expect(pasillo).toBeGreaterThan(0);
  });
  it('los muros del mapa RF pasan al motor con las mismas capas (plomo → PB, concreto → CONCRETE235)', () => {
    const b = barrerasGammaDesdeParedes(paredesRFDesdePlano({ barriers: barreras }), barreras);
    expect(b).toHaveLength(barreras.length);
    expect(b[0].shieldingLayers).toEqual([{ materialCode: 'CONCRETE235', thickness_mm: 150 }, { materialCode: 'PB', thickness_mm: 10 }]);
    // Tablaroca → yeso; madera no cuenta.
    const w = barrerasGammaDesdeParedes([{ id: 'm', nombre: 'm', x1: 0, y1: 0, x2: 1, y2: 0, barrera: { capas: [{ material: 'madera', espesor_mm: 40 }] } }]);
    expect(w).toHaveLength(0);
  });
});

describe('electronicaTID — semáforo y equipos', () => {
  it('el componente más sensible manda (sensor de imagen 10 Gy antes que la MCU)', () => {
    const e = evaluarTID(['fpgaMcu', 'sensorImagen'], 0.5, 10);
    expect(e.limitante.clase).toBe('sensorImagen');
    expect(e.semaforo).toBe('ambar');
    expect(evaluarTID(['bateria'], 0.5, 10).semaforo).toBe('verde');
    expect(evaluarTID(['flash'], 6, 10).semaforo).toBe('rojo');
    expect(UMBRALES_COMPONENTE.sensorImagen.inicio_Gy).toBeLessThan(UMBRALES_COMPONENTE.fpgaMcu.inicio_Gy);
  });
  it('en el cuarto de ejemplo, lo pegado al paciente se calienta y lo del pasillo queda en verde', () => {
    const barreras = barrerasCuartoI131();
    const res = Object.fromEntries(EQUIPOS_CUARTO_I131.map((eq) => {
      // Los del pasillo (AP y gateway) van en el plafón del pasillo, 1 m al sur del muro sur (y = 325 px).
      const base = eq.enEmisorDe ? { x: 200, y: 375 } : PACIENTE_CUARTO_I131;
      const x = base.x + eq.dx_m / ESCALA_CUARTO_I131_M_PX, y = base.y + eq.dy_m / ESCALA_CUARTO_I131_M_PX;
      return [eq.id, evaluarEquipo({ ...eq, x, y, z: eq.z_m }, barreras, PACIENTE_CUARTO_I131, ESCALA_CUARTO_I131_M_PX, P)];
    }));
    expect(res.pulsera.dosisAnual_Gy).toBeGreaterThan(res.monitor.dosisAnual_Gy);
    expect(res.monitor.dosisAnual_Gy).toBeGreaterThan(res.tv.dosisAnual_Gy);
    expect(res.router.transmision).toBeLessThan(0.1);
    expect(res.router.evaluacion.semaforo).toBe('verde');
    expect(EQUIPOS_CUARTO_I131.filter((e) => e.ubicacion === 'cuarto').map((e) => e.id)).toEqual(['monitor', 'camara', 'bomba', 'tv']);
  });
  it('estado RF por umbral y margen', () => {
    expect(estadoRF(-60, -82, 15)).toBe('buena');
    expect(estadoRF(-75, -82, 15)).toBe('marginal');
    expect(estadoRF(-95, -82, 15)).toBe('sin-servicio');
    expect(estadoRF(null, -82, 15)).toBe('sin-capa');
  });
});

describe('electronicaTID — malla, escala log y leyenda', () => {
  const barreras = barrerasCuartoI131();
  const malla = { nx: 12, ny: 12, x0: 80, y0: 80, celda_px: 25, alturas_m: [0.25, 1.25, 2.25] };
  const c = calcularCampoTID(malla, barreras, PACIENTE_CUARTO_I131, ESCALA_CUARTO_I131_M_PX, P);
  it('misma malla que el campo RF; máximo cerca del paciente; fuera del cuarto mucho menor', () => {
    expect(c.dosis).toHaveLength(12 * 12 * 3);
    const corte = corteTID(c, 0.8);
    const k = (i: number, j: number) => j * 12 + i;
    const iP = Math.floor((PACIENTE_CUARTO_I131.x - 80) / 25), jP = Math.floor((PACIENTE_CUARTO_I131.y - 80) / 25);
    const jPasillo = Math.floor((345 - 80) / 25);
    expect(corte[k(iP, jP)]).toBeGreaterThan(10 * corte[k(iP, jPasillo)]);
  });
  it('escala log 1 mGy…100 Gy con 6 marcas; rampa monótona en luminosidad', () => {
    expect(posicionLog(1e-3)).toBe(0);
    expect(posicionLog(100)).toBe(1);
    expect(posicionLog(1)).toBeCloseTo(0.6, 6);
    expect(marcasLeyendaTID().map((m) => m.etiqueta)).toEqual(['1 mGy', '10 mGy', '100 mGy', '1 Gy', '10 Gy', '100 Gy']);
    const lum = (t: number) => { const [r, g, b] = colorLog(t); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    for (let t = 0.1; t <= 1; t += 0.1) expect(lum(t)).toBeGreaterThan(lum(t - 0.1));
  });
  it('imagen con superposición RF: rayado donde no hay servicio', () => {
    const v = new Float32Array(12 * 12).fill(1);
    const rf = new Float32Array(12 * 12).fill(-50); rf[0] = -120;
    const img = imagenCorteTID(c, v, { rf: { nivel: rf, umbral_dBm: -90 }, sub: 4 });
    expect(img.width).toBe(48);
    const px = (x: number, y: number) => Array.from(img.data.slice((y * 48 + x) * 4, (y * 48 + x) * 4 + 3));
    expect(px(1, 0)).not.toEqual(px(21, 20)); // celda sin servicio: oscurecida o contorno
  });
});
