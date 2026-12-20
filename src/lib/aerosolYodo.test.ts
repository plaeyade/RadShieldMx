import { describe, expect, it } from 'vitest';
import { BIOCINETICA_ABLACION, enCuerpo, simularBiocinetica } from './biocineticaYodo';
import {
  AIRE_CUARTO_TIPICO,
  FRACCION_FORMAS,
  calibrarKex,
  dosisPorInhalacion,
  lambdaDeposito,
  simularAire,
  type ParametrosAire,
} from './aerosolYodo';

const kEx = calibrarKex(BIOCINETICA_ABLACION, 0.0025);
const aire: ParametrosAire = { ...AIRE_CUARTO_TIPICO, kEx_h: kEx };
const serie = simularAire(BIOCINETICA_ABLACION, aire, 7 * 24);

describe('yodo-131 en el aire del cuarto (tarea 142)', () => {
  it('la calibración devuelve la fracción exhalada que se le pide', () => {
    const curva = simularBiocinetica(BIOCINETICA_ABLACION, 7 * 24, 0.02, 0);
    let integral = 0;
    for (let i = 1; i < curva.length; i++) {
      integral += ((enCuerpo(curva[i - 1]) + enCuerpo(curva[i])) / 2) * (curva[i].t_h - curva[i - 1].t_h);
    }
    const fraccion = (kEx * integral) / BIOCINETICA_ABLACION.actividad_MBq;
    expect(fraccion).toBeCloseTo(0.0025, 4);
  });

  it('la masa cierra: lo exhalado acaba en el aire, en las superficies o fuera por ventilación', () => {
    const fin = serie[serie.length - 1];
    const enAire_MBq = (fin.total_Bq_m3 * aire.volumen_m3) / 1e6;
    const contabilizado = enAire_MBq + fin.depositado_MBq + fin.ventilado_MBq;
    const exhaladoMax = 0.0025 * BIOCINETICA_ABLACION.actividad_MBq;
    // Con decaimiento físico de por medio, lo contabilizado no puede superar lo exhalado,
    // y a 7 días tiene que ser una parte apreciable de ello.
    expect(contabilizado).toBeLessThanOrEqual(exhaladoMax * 1.001);
    expect(contabilizado).toBeGreaterThan(exhaladoMax * 0.5);
  });

  it('el orgánico domina el aire porque no se deposita', () => {
    const pico = serie.reduce((a, b) => (b.total_Bq_m3 > a.total_Bq_m3 ? b : a));
    expect(pico.concentracion.organico / pico.total_Bq_m3).toBeGreaterThan(0.95);
  });

  it('el elemental se deposita mucho más rápido que el aerosol, y el orgánico nada', () => {
    expect(lambdaDeposito(aire, 'organico')).toBe(0);
    expect(lambdaDeposito(aire, 'elemental')).toBeGreaterThan(10 * lambdaDeposito(aire, 'aerosol'));
  });

  it('subir los recambios de aire baja la concentración', () => {
    const quieto = simularAire(BIOCINETICA_ABLACION, { ...aire, ach: 2 }, 48);
    const ventilado = simularAire(BIOCINETICA_ABLACION, { ...aire, ach: 12 }, 48);
    const picoQ = Math.max(...quieto.map((e) => e.total_Bq_m3));
    const picoV = Math.max(...ventilado.map((e) => e.total_Bq_m3));
    expect(picoV).toBeLessThan(picoQ);
  });

  it('cae en el orden de magnitud medido en hospitales (28 a 492 Bq/m³)', () => {
    const pico = Math.max(...serie.map((e) => e.total_Bq_m3));
    // Contraste con Radiat Environ Biophys 2018;57:77-82. No es validación: allí se midió en
    // sala de preparación y estación de enfermería, no en el cuarto con el paciente dentro.
    expect(pico).toBeGreaterThan(1);
    expect(pico).toBeLessThan(50000);
  });

  it('el acompañante que entra una hora al día recibe mucho menos que quien se queda', () => {
    const todoElTiempo = dosisPorInhalacion(serie, 'publico', 1.2, 0, 48);
    let unaHoraAlDia = 0;
    for (const d of [0, 1]) unaHoraAlDia += dosisPorInhalacion(serie, 'publico', 1.2, d * 24 + 10, d * 24 + 11).dosis_mSv;
    expect(unaHoraAlDia).toBeLessThan(todoElTiempo.dosis_mSv / 5);
    expect(unaHoraAlDia).toBeGreaterThan(0);
  });

  it('el trabajador tiene coeficientes menores que el público para la misma exposición', () => {
    const pub = dosisPorInhalacion(serie, 'publico', 1.2, 0, 24).dosis_mSv;
    const tra = dosisPorInhalacion(serie, 'trabajador', 1.2, 0, 24).dosis_mSv;
    expect(tra).toBeLessThan(pub);
  });

  it('rechaza un reparto de formas que no sume 1', () => {
    expect(() => simularAire(BIOCINETICA_ABLACION, { ...aire, fraccion: { ...FRACCION_FORMAS, organico: 0.5 } }, 1))
      .toThrow(/suman/);
  });
});
