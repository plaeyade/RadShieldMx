// Puente con Sionna RT y mallas externas (VITE_RF_SIONNA_MEDICIONES) — docs/RF-SIONNA-RT.md.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { barrerasCuartoI131, ESCALA_CUARTO_I131_M_PX, NOMBRE_CUARTO_I131 } from '@/lib/rf/ejemploCuartoI131';
import { paredesRFDesdePlano } from '@/lib/rf/mapaRF';
import { calcularCampo3D, ENVOLVENTE_POR_OMISION, huellaDeParedes, nivelEnPunto, type ParedRF3D } from '@/lib/rf/campoRF3D';
import { SERVICIOS_RF, servicioPorId } from '@/lib/rf/bandasRF';
import { compararMallaConModelo, escenaParaSionna, parsearMallaExterna, SIN_RAYOS_DBM } from '@/lib/rf/escenaSionna';
import { juntasEjemploCuartoI131 } from '@/lib/rf/fugaJuntas';

const esc = ESCALA_CUARTO_I131_M_PX;
const paredes: ParedRF3D[] = paredesRFDesdePlano({ barriers: barrerasCuartoI131() });
const h = huellaDeParedes(paredes);
const ap = { id: 'ap', nombre: 'AP', x: (h.x0 + h.x1) / 2, y: h.y1 + 1 / esc, z_m: 2.7, pire_dBm: 20 };
const wifi = servicioPorId('wifi24')!;
const campo = calcularCampo3D(wifi, paredes, { interiores: [ap] }, { escala_m_px: esc });

/** Escena de ejemplo (la misma que herramientas/sionna_rt/ejemplo_cuarto_i131.json). */
function escenaEjemplo() {
  const servicios = ['lte700', 'nr3500', 'wifi24', 'wifi5', 'ble', 'wmts608'].map((id) => SERVICIOS_RF.find((s) => s.id === id)!);
  return escenaParaSionna({
    nombre: NOMBRE_CUARTO_I131, paredes, escala_m_px: esc, campo, envolvente: ENVOLVENTE_POR_OMISION, fecha: '2026-11-29',
    emisores: servicios.map((s) => ({
      servicio: s,
      interior: s.tipoEmisor === 'interior' ? { ...ap, id: `${s.id}-e1`, pire_dBm: s.pire_dBm ?? 0 } : null,
      exterior: s.tipoEmisor === 'exterior' ? { id: `${s.id}-ext`, nombre: 'Radiobase', azimut_deg: 45, elevacion_deg: 5, nivelFachada_dBm: s.nivelFachada_dBm ?? -80 } : null,
    })),
    juntas: juntasEjemploCuartoI131(),
  });
}

describe('escenaParaSionna', () => {
  it('exporta en metros: muros con capas, huella, emisores y la misma malla que el modelo', () => {
    const e = escenaEjemplo();
    expect(e.paredes).toHaveLength(7);
    expect(e.paredes[0]).toMatchObject({ x1: 2, y1: 2, x2: 2, y2: 6.5 });
    expect(e.paredes[0].capas).toEqual([{ material: 'concreto', espesor_mm: 150 }, { material: 'plomo', espesor_mm: 10 }]);
    expect(e.huella).toEqual({ x0: 2, y0: 2, x1: 8, y1: 6.5 });
    expect(e.malla.celda_m).toBe(0.25);
    expect(e.malla.x1_m - e.malla.x0_m).toBeCloseTo(campo.nx * 0.25, 6);
    expect(e.emisores.find((x) => x.servicio === 'wifi24')).toMatchObject({ tipo: 'interior', x_m: 5, y_m: 7.5, z_m: 2.7, pire_dBm: 20 });
    expect(e.emisores.find((x) => x.servicio === 'lte700')).toMatchObject({ tipo: 'exterior', azimut_deg: 45 });
    expect(e.juntas).toHaveLength(5);
  });

  it('el JSON de ejemplo del script de Sionna coincide con el exportador', () => {
    const ruta = resolve(__dirname, '../../../herramientas/sionna_rt/ejemplo_cuarto_i131.json');
    const e = escenaEjemplo();
    if (process.env.GENERAR_EJEMPLO_SIONNA === '1' || !existsSync(ruta)) writeFileSync(ruta, `${JSON.stringify(e, null, 1)}\n`);
    expect(JSON.parse(readFileSync(ruta, 'utf8'))).toEqual(JSON.parse(JSON.stringify(e)));
  });
});

describe('malla externa', () => {
  it('lee el CSV de Sionna con comentario y celdas sin rayos', () => {
    const r = parsearMallaExterna('# Sionna RT 2.2.0 (cuda_ad_mono_polarized)\nx_m,y_m,z_m,nivel_dBm,servicio,fuente\n1.0,1.0,1.25,-40.5,wifi24,sionna\n3,3,1.25,-200,wifi24,sionna\nbasura\n');
    expect(r.fuente).toMatch(/Sionna RT 2\.2\.0/);
    expect(r.puntos).toHaveLength(2);
    expect(r.errores).toHaveLength(1);
  });

  it('compara: sesgo y RMSE exactos con +3 dB; las celdas sin rayos sólo cuentan en la clase', () => {
    const puntos = [] as { x_m: number; y_m: number; z_m: number; nivel_dBm: number; servicio: string; fuente: string }[];
    for (let x = 1; x < 9; x += 0.5) for (let y = 7; y < 8; y += 0.25) puntos.push({ x_m: x, y_m: y, z_m: 1.25, nivel_dBm: nivelEnPunto(campo, x, y, 1.25) + 3, servicio: 'wifi24', fuente: 'prueba' });
    puntos.push({ x_m: 3, y_m: 3, z_m: 1.25, nivel_dBm: SIN_RAYOS_DBM, servicio: 'wifi24', fuente: 'prueba' });
    puntos.push({ x_m: 3, y_m: 3, z_m: 1.25, nivel_dBm: -50, servicio: 'ble', fuente: 'otra capa' });
    const c = compararMallaConModelo(campo, puntos);
    expect(c.n).toBe(puntos.length - 1);
    expect(c.nSinSenal).toBe(1);
    expect(c.sesgo_dB).toBeCloseTo(3, 4);
    expect(c.rmse_dB).toBeCloseTo(3, 4);
    expect(c.confusion.flat().reduce((a, b) => a + b, 0)).toBe(c.n);
  });
});
