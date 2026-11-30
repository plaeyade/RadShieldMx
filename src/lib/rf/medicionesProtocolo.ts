/**
 * Importador del CSV del PROTOCOLO de medición de señal en el cuarto (celular, Wi-Fi, BLE, WMTS) para el Mapa RF 3D
 * (bandera VITE_RF_SIONNA_MEDICIONES, apagada por omisión). Protocolo y formato: docs/RF-PROTOCOLO-MEDICION.md.
 *
 * El CSV simple del modo «tiempo real» (x_m, y_m, z_m, rssi_dBm[, servicio]) sigue funcionando igual. Este formato
 * guarda además lo que hace falta para auditar una medición: fecha y hora, punto de la malla, tecnología, banda y
 * canal, identificador de la celda o del AP, métrica (RSRP, RSSI…), equipo y app, orientación, repetición y estado de
 * la puerta. El importador:
 *   · reconoce los encabezados en español o inglés y separadores «,», «;» o tabulador;
 *   · infiere el servicio del Mapa RF 3D a partir de la tecnología y la banda / canal si no viene la columna «servicio»;
 *   · completa las coordenadas de una fila con las del mismo punto_id si vienen vacías;
 *   · agrupa repeticiones y orientaciones por punto, servicio y estado de puerta, y toma la MEDIANA en dB (robusta al
 *     desvanecimiento); informa la dispersión;
 *   · avisa de métricas mezcladas (RSSI en celular, que no es comparable con RSRP) y valores fuera de rango.
 */
import { SERVICIOS_RF } from './bandasRF';
import type { Medicion } from './fusionMediciones';

export const COLUMNAS_PROTOCOLO = [
  'fecha_hora', 'sitio', 'cuarto', 'punto_id', 'x_m', 'y_m', 'z_m', 'servicio', 'tecnologia', 'banda', 'canal',
  'celda_o_bssid', 'metrica', 'valor_dBm', 'rsrq_dB', 'sinr_dB', 'equipo', 'app', 'orientacion_deg', 'repeticion',
  'puerta', 'ocupacion', 'notas',
] as const;

const ALIAS: Record<string, readonly string[]> = {
  fecha_hora: ['fecha_hora', 'fecha', 'timestamp', 'time', 'datetime', 'hora'],
  punto_id: ['punto_id', 'punto', 'point', 'point_id', 'id_punto'],
  x_m: ['x_m', 'x'], y_m: ['y_m', 'y'], z_m: ['z_m', 'z', 'altura_m', 'altura', 'h_m'],
  servicio: ['servicio', 'capa', 'service', 'layer'],
  tecnologia: ['tecnologia', 'tecnología', 'technology', 'tech', 'rat', 'tipo'],
  banda: ['banda', 'band', 'frecuencia_mhz', 'f_mhz', 'freq_mhz', 'frequency'],
  canal: ['canal', 'channel', 'earfcn', 'nrarfcn', 'arfcn'],
  celda_o_bssid: ['celda_o_bssid', 'bssid', 'pci', 'cell_id', 'celda', 'mac', 'ssid'],
  metrica: ['metrica', 'métrica', 'metric'],
  valor_dBm: ['valor_dbm', 'valor', 'rssi_dbm', 'rssi', 'rsrp_dbm', 'rsrp', 'nivel_dbm', 'nivel', 'dbm', 'level'],
  rsrq_dB: ['rsrq_db', 'rsrq'], sinr_dB: ['sinr_db', 'sinr', 'snr_db', 'snr'],
  equipo: ['equipo', 'device', 'dispositivo', 'telefono', 'teléfono'], app: ['app', 'aplicacion', 'aplicación', 'software'],
  orientacion_deg: ['orientacion_deg', 'orientacion', 'orientación', 'azimut', 'heading'],
  repeticion: ['repeticion', 'repetición', 'rep', 'repeat'],
  puerta: ['puerta', 'door'], ocupacion: ['ocupacion', 'ocupación', 'occupancy'], notas: ['notas', 'notes', 'comentario'],
  sitio: ['sitio', 'site', 'sede'], cuarto: ['cuarto', 'room', 'sala'],
};

export interface FilaProtocolo {
  linea: number;
  fecha_hora?: string; punto_id?: string; x_m: number; y_m: number; z_m: number;
  servicio?: string; tecnologia?: string; banda?: string; canal?: string; celda_o_bssid?: string;
  metrica?: string; valor_dBm: number; equipo?: string; app?: string; orientacion_deg?: number; repeticion?: number;
  puerta?: 'cerrada' | 'abierta'; ocupacion?: string;
}

export interface PuntoAgregado {
  clave: string; punto_id?: string; servicio: string; puerta?: string;
  x_m: number; y_m: number; z_m: number;
  n: number; mediana_dBm: number; min_dBm: number; max_dBm: number; desv_dB: number;
  metricas: string[];
}

export interface ResultadoProtocolo {
  filas: FilaProtocolo[];
  puntos: PuntoAgregado[];
  /** Listas para `fusionarMediciones` (una por punto y servicio, mediana). */
  mediciones: Medicion[];
  errores: string[];
  avisos: string[];
}

const norm = (s: string) => s.trim().toLowerCase().replace(/^"|"$/g, '').normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Servicio del Mapa RF 3D a partir de tecnología + banda/canal (o el texto del servicio). undefined si no se reconoce. */
export function inferirServicio(tec = '', banda = '', canal = '', servicio = ''): string | undefined {
  const s = norm(servicio);
  if (s && SERVICIOS_RF.some((x) => x.id === s)) return s;
  const t = norm(`${tec} ${servicio}`), b = norm(banda).replace(/\s+/g, ''), c = Number(norm(canal));
  const f = Number(b.replace(/(mhz|ghz)$/, '')) * (/ghz$/.test(b) ? 1000 : 1);
  const enRango = (a: number, z: number) => Number.isFinite(f) && f >= a && f <= z;
  if (/ble|bluetooth/.test(t)) return 'ble';
  if (/wmts|telemetr/.test(t)) return enRango(1300, 1500) || /14|139|143/.test(b) ? 'wmts14' : 'wmts608';
  if (/tv|tdt|atsc/.test(t)) return 'tvuhf';
  if (/das|repetidor/.test(t)) return 'das';
  if (/wi-?fi|wlan|802\.11/.test(t)) {
    if (/^6(e|ghz)?$/.test(b) || enRango(5925, 7125) || (/6e/.test(t))) return 'wifi6';
    if (/^5(ghz)?$/.test(b) || enRango(5150, 5895) || (c >= 32 && c <= 177)) return 'wifi5';
    return 'wifi24';
  }
  if (/lte|4g|nr|5g|3g|umts|wcdma|celular|gsm/.test(t)) {
    const bb = b.replace(/^(b|n|banda)/, '');
    if (/n78|^78$/.test(b) || bb === '78' || enRango(3300, 3800) || bb === '3500') return 'nr3500';
    if (['28', '700'].includes(bb) || enRango(703, 803)) return 'lte700';
    if (['5', '850'].includes(bb) || enRango(824, 894)) return 'lte850';
    if (['2', '25', '1900'].includes(bb) || enRango(1850, 1995)) return 'lte1900';
    if (['4', '66', 'aws', '1700', '2100'].includes(bb) || enRango(1710, 1780) || enRango(2110, 2200)) return 'lteaws';
    if (['7', '41', '38', '2500', '2600'].includes(bb) || enRango(2496, 2690)) return 'lte2500';
  }
  return undefined;
}

const mediana = (v: number[]) => { const s = [...v].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/** Lee el CSV del protocolo. `puerta` filtra por estado (por omisión, todas; la validación usa «cerrada»). */
export function parsearCSVProtocolo(texto: string, opciones: { puerta?: 'cerrada' | 'abierta' | 'todas' } = {}): ResultadoProtocolo {
  const errores: string[] = [], avisos: string[] = [];
  const lineas = texto.split(/\r?\n/).map((l, i) => ({ l: l.trim(), i: i + 1 })).filter(({ l }) => l && !l.startsWith('#'));
  if (!lineas.length) return { filas: [], puntos: [], mediciones: [], errores: ['CSV vacío'], avisos };
  const sep = lineas[0].l.includes(';') ? ';' : lineas[0].l.includes('\t') ? '\t' : ',';
  const cab = lineas[0].l.split(sep).map(norm);
  const idx: Partial<Record<string, number>> = {};
  for (const [k, al] of Object.entries(ALIAS)) {
    const i = cab.findIndex((c) => al.map(norm).includes(c));
    if (i >= 0) idx[k] = i;
  }
  if (idx.valor_dBm == null) return { filas: [], puntos: [], mediciones: [], errores: ['Falta la columna del nivel (valor_dBm, rssi o rsrp)'], avisos };
  if (idx.punto_id == null && (idx.x_m == null || idx.y_m == null)) return { filas: [], puntos: [], mediciones: [], errores: ['Faltan punto_id o las coordenadas x_m, y_m'], avisos };
  const coordsPunto = new Map<string, { x: number; y: number; z: number }>();
  const filas: FilaProtocolo[] = [];
  for (const { l, i } of lineas.slice(1)) {
    const c = l.split(sep).map((v) => v.trim().replace(/^"|"$/g, ''));
    const g = (k: string) => (idx[k] != null ? c[idx[k]!] ?? '' : '');
    const num = (k: string) => { const v = g(k); return v === '' ? Number.NaN : Number(v.replace(',', '.')); };
    const pid = g('punto_id') || undefined;
    let x = num('x_m'), y = num('y_m'), z = num('z_m');
    if (pid && [x, y].every(Number.isFinite)) { if (!coordsPunto.has(pid)) coordsPunto.set(pid, { x, y, z: Number.isFinite(z) ? z : 1 }); }
    else if (pid && coordsPunto.has(pid)) { const p = coordsPunto.get(pid)!; x = p.x; y = p.y; if (!Number.isFinite(z)) z = p.z; }
    const valor = num('valor_dBm');
    const servicio = inferirServicio(g('tecnologia'), g('banda'), g('canal'), g('servicio'));
    const puertaTxt = norm(g('puerta'));
    const fila: FilaProtocolo = {
      linea: i, fecha_hora: g('fecha_hora') || undefined, punto_id: pid, x_m: x, y_m: y, z_m: Number.isFinite(z) ? z : 1,
      servicio, tecnologia: g('tecnologia') || undefined, banda: g('banda') || undefined, canal: g('canal') || undefined,
      celda_o_bssid: g('celda_o_bssid') || undefined, metrica: g('metrica') ? norm(g('metrica')).toUpperCase() : undefined,
      valor_dBm: valor, equipo: g('equipo') || undefined, app: g('app') || undefined,
      orientacion_deg: Number.isFinite(num('orientacion_deg')) ? num('orientacion_deg') : undefined,
      repeticion: Number.isFinite(num('repeticion')) ? num('repeticion') : undefined,
      puerta: /abiert|open/.test(puertaTxt) ? 'abierta' : /cerrad|closed/.test(puertaTxt) ? 'cerrada' : undefined,
      ocupacion: g('ocupacion') || undefined,
    };
    if (![fila.x_m, fila.y_m].every(Number.isFinite)) { errores.push(`Línea ${i}: sin coordenadas (punto ${pid ?? '—'})`); continue; }
    if (!Number.isFinite(valor) || valor > 30 || valor < -160) { errores.push(`Línea ${i}: nivel fuera de rango «${g('valor_dBm')}»`); continue; }
    if (!servicio) { errores.push(`Línea ${i}: no se reconoce el servicio («${g('tecnologia')} ${g('banda')} ${g('servicio')}»)`); continue; }
    filas.push(fila);
  }
  const usar = filas.filter((f) => !opciones.puerta || opciones.puerta === 'todas' || (f.puerta ?? 'cerrada') === opciones.puerta);
  const grupos = new Map<string, FilaProtocolo[]>();
  for (const f of usar) {
    const pk = f.punto_id ?? `${f.x_m.toFixed(2)},${f.y_m.toFixed(2)},${f.z_m.toFixed(2)}`;
    const k = `${f.servicio}|${pk}|${f.puerta ?? ''}`;
    (grupos.get(k) ?? grupos.set(k, []).get(k)!).push(f);
  }
  const puntos: PuntoAgregado[] = [...grupos.entries()].map(([clave, fs]) => {
    const v = fs.map((f) => f.valor_dBm);
    const m = v.reduce((s, x) => s + x, 0) / v.length;
    return {
      clave, punto_id: fs[0].punto_id, servicio: fs[0].servicio!, puerta: fs[0].puerta,
      x_m: fs[0].x_m, y_m: fs[0].y_m, z_m: fs[0].z_m, n: v.length, mediana_dBm: mediana(v), min_dBm: Math.min(...v), max_dBm: Math.max(...v),
      desv_dB: Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0) / Math.max(1, v.length - 1)),
      metricas: [...new Set(fs.map((f) => f.metrica ?? ''))].filter(Boolean),
    };
  });
  const celularRSSI = filas.filter((f) => SERVICIOS_RF.find((s) => s.id === f.servicio)?.grupo === 'celular' && f.metrica && f.metrica !== 'RSRP');
  if (celularRSSI.length) avisos.push(`${celularRSSI.length} filas de celular con métrica ${[...new Set(celularRSSI.map((f) => f.metrica))].join('/')}: el mapa usa RSRP (dBm por recurso); el RSSI de LTE es ~20–30 dB mayor y no es comparable.`);
  const disp = puntos.filter((p) => p.n >= 2 && p.desv_dB > 6);
  if (disp.length) avisos.push(`${disp.length} puntos con desviación > 6 dB entre repeticiones: revisar orientación, personas cerca o puerta.`);
  const pocas = puntos.filter((p) => p.n < 3);
  if (pocas.length && puntos.length) avisos.push(`${pocas.length} de ${puntos.length} puntos con menos de 3 lecturas (el protocolo pide 4 orientaciones × 1 o más repeticiones).`);
  const mixto = new Set(usar.map((f) => f.puerta ?? '')).size > 1;
  if (mixto) avisos.push('Hay lecturas con la puerta abierta y cerrada: se agrupan por separado; para validar el blindaje usar sólo «cerrada».');
  const mediciones: Medicion[] = puntos.map((p) => ({ x_m: p.x_m, y_m: p.y_m, z_m: p.z_m, rssi_dBm: p.mediana_dBm, servicio: p.servicio }));
  return { filas, puntos, mediciones, errores, avisos };
}

/**
 * Malla de puntos del protocolo: retícula de `paso_m` dentro de un rectángulo (m), a `margen_m` de los muros, a las
 * alturas dadas (cama/torso 1.0 m y de pie 1.5 m por omisión). Devuelve el CSV listo para llenar en el sitio.
 */
export function plantillaMallaPuntos(lim: { x0: number; y0: number; x1: number; y1: number }, paso_m = 1, alturas_m: readonly number[] = [1.0, 1.5], margen_m = 0.5, servicios: readonly string[] = ['lte700', 'wifi24', 'wifi5', 'ble']): string {
  const filas = [COLUMNAS_PROTOCOLO.join(',')];
  let n = 0;
  const xs: number[] = [], ys: number[] = [];
  for (let x = lim.x0 + margen_m; x <= lim.x1 - margen_m + 1e-9; x += paso_m) xs.push(Math.round(x * 100) / 100);
  for (let y = lim.y0 + margen_m; y <= lim.y1 - margen_m + 1e-9; y += paso_m) ys.push(Math.round(y * 100) / 100);
  for (const z of alturas_m) for (const y of ys) for (const x of xs) {
    n++;
    const id = `P${String(n).padStart(3, '0')}`;
    for (const s of servicios) {
      const sv = SERVICIOS_RF.find((v) => v.id === s);
      const met = sv?.grupo === 'celular' ? 'RSRP' : 'RSSI';
      filas.push([ '', '', '', id, x, y, z, s, sv?.grupo ?? '', '', '', '', met, '', '', '', '', '', 0, 1, 'cerrada', 'vacio', '' ].join(','));
    }
  }
  return filas.join('\n') + '\n';
}
