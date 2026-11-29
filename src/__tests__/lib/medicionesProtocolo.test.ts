// CSV del protocolo de medición (VITE_RF_SIONNA_MEDICIONES) — docs/RF-PROTOCOLO-MEDICION.md.
import { describe, expect, it } from 'vitest';
import { COLUMNAS_PROTOCOLO, inferirServicio, parsearCSVProtocolo, plantillaMallaPuntos } from '@/lib/rf/medicionesProtocolo';

describe('inferirServicio', () => {
  it.each([
    ['LTE', '28', '', 'lte700'], ['LTE', 'B5', '', 'lte850'], ['LTE', '1900', '', 'lte1900'], ['LTE', 'B66', '', 'lteaws'],
    ['LTE', 'B41', '', 'lte2500'], ['5G NR', 'n78', '', 'nr3500'], ['Wi-Fi', '', '6', 'wifi24'], ['Wi-Fi', '', '36', 'wifi5'],
    ['WiFi', '5 GHz', '', 'wifi5'], ['Wi-Fi 6E', '6', '', 'wifi6'], ['BLE', '', '', 'ble'], ['WMTS', '611', '', 'wmts608'],
    ['WMTS', '1430', '', 'wmts14'], ['TDT', '', '', 'tvuhf'],
  ])('%s %s %s → %s', (t, b, c, s) => expect(inferirServicio(t, b, c)).toBe(s));
  it('respeta la columna servicio si ya es un id', () => expect(inferirServicio('', '', '', 'wifi5')).toBe('wifi5'));
});

const CSV = [
  'fecha_hora;punto_id;x_m;y_m;z_m;tecnologia;banda;canal;metrica;valor_dBm;equipo;app;orientacion_deg;repeticion;puerta',
  '2026-12-02T10:00;P001;2,5;2,5;1,0;LTE;28;;RSRP;-98;Teléfono A;app;0;1;cerrada',
  '2026-12-02T10:01;P001;;;;LTE;28;;RSRP;-100;Teléfono A;app;90;1;cerrada',
  '2026-12-02T10:02;P001;;;;LTE;28;;RSRP;-101;Teléfono A;app;180;1;cerrada',
  '2026-12-02T10:03;P001;;;;LTE;28;;RSRP;-97;Teléfono A;app;270;1;cerrada',
  '2026-12-02T10:04;P001;;;;Wi-Fi;;6;RSSI;-71;Teléfono A;app;0;1;cerrada',
  '2026-12-02T10:05;P001;;;;Wi-Fi;;6;RSSI;-60;Teléfono A;app;0;1;abierta',
  '2026-12-02T10:06;P002;3.5;2.5;1.0;LTE;28;;RSSI;-70;Teléfono A;app;0;1;cerrada',
  '2026-12-02T10:07;P003;;;;LTE;28;;RSRP;-90;Teléfono A;app;0;1;cerrada',
  '2026-12-02T10:08;P002;;;;Zigbee;;;RSSI;-80;Teléfono A;app;0;1;cerrada',
].join('\n');

describe('parsearCSVProtocolo', () => {
  it('agrupa repeticiones por punto y servicio con la mediana, completa coordenadas y filtra la puerta', () => {
    const r = parsearCSVProtocolo(CSV, { puerta: 'cerrada' });
    const p1 = r.puntos.find((p) => p.punto_id === 'P001' && p.servicio === 'lte700')!;
    expect(p1).toMatchObject({ n: 4, x_m: 2.5, y_m: 2.5, z_m: 1, mediana_dBm: -99, min_dBm: -101, max_dBm: -97 });
    expect(r.puntos.find((p) => p.punto_id === 'P001' && p.servicio === 'wifi24')).toMatchObject({ n: 1, mediana_dBm: -71 });
    expect(r.mediciones).toContainEqual({ x_m: 2.5, y_m: 2.5, z_m: 1, rssi_dBm: -99, servicio: 'lte700' });
    expect(r.errores.some((e) => /P003/.test(e))).toBe(true); // sin coordenadas
    expect(r.errores.some((e) => /servicio/.test(e))).toBe(true); // Zigbee
    expect(r.avisos.some((a) => /RSSI/.test(a) && /RSRP/.test(a))).toBe(true);
  });

  it('con «todas» separa puerta abierta y cerrada y avisa', () => {
    const r = parsearCSVProtocolo(CSV, { puerta: 'todas' });
    expect(r.puntos.filter((p) => p.punto_id === 'P001' && p.servicio === 'wifi24')).toHaveLength(2);
    expect(r.avisos.some((a) => /abierta y cerrada/.test(a))).toBe(true);
  });

  it('sin columna de nivel, error claro', () => {
    expect(parsearCSVProtocolo('x_m,y_m\n1,2').errores[0]).toMatch(/nivel/);
  });
});

describe('plantillaMallaPuntos', () => {
  it('retícula de 1 m a 0.5 m de los muros, dos alturas, una fila por servicio', () => {
    const t = plantillaMallaPuntos({ x0: 2, y0: 2, x1: 6, y1: 6.5 }, 1, [1, 1.5], 0.5, ['lte700', 'wifi24']);
    const filas = t.trim().split('\n');
    expect(filas[0]).toBe(COLUMNAS_PROTOCOLO.join(','));
    // x: 2.5..5.5 (4), y: 2.5..6.0 (4) → 16 puntos × 2 alturas × 2 servicios
    expect(filas).toHaveLength(1 + 16 * 2 * 2);
    expect(filas[1]).toMatch(/^,,,P001,2.5,2.5,1,lte700,celular,.*RSRP/);
  });
});
