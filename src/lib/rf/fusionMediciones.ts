/**
 * Mapa RF 3D — modo «tiempo real»: mediciones de un escáner (RSSI por punto) fusionadas con el modelo.
 * Bandera VITE_MAPA_RF_3D (apagada por omisión). Documentación: docs/MAPA-RF-3D.md §5.
 *
 * Se interpola el RESIDUO r = medido − modelo, no el nivel: lejos de las mediciones el resultado vuelve al modelo
 * (física de paredes y distancia) y cerca de ellas lo corrige.
 *
 *  - IDW (Shepard): r̂(p) = Σ wᵢ rᵢ / Σ wᵢ, wᵢ = 1/dᵢ^p, sólo con mediciones a menos del radio de influencia; con
 *    una atenuación suave hacia 0 en el borde del radio.
 *  - Kriging ordinario con variograma exponencial γ(h) = c0 + c·(1 − e^{−3h/a}) (nugget c0, meseta c0 + c, alcance
 *    práctico a), ajustado por mínimos cuadrados ponderados sobre el variograma empírico. Forma dual para el
 *    estimador (O(n) por celda) y validación cruzada «dejando uno fuera» exacta (Dubrule, 1983).
 *
 * Entradas: CSV (x_m, y_m, z_m, rssi_dBm[, servicio]) o mensajes de WebSocket en JSON ({x, y, z, rssi, servicio})
 * o CSV de una línea. Coordenadas en metros desde el origen del plano (px · escala).
 */
import { nivelEnPunto, type Campo3D } from './campoRF3D';

export interface Medicion { x_m: number; y_m: number; z_m: number; rssi_dBm: number; servicio?: string; t?: number }

const NUM = (s: string | undefined) => (s == null ? NaN : Number(String(s).trim().replace(/^"|"$/g, '')));

/** Lee un CSV de mediciones. Acepta «,», «;» o tabulador y encabezados en español o inglés. */
export function parsearCSVMediciones(texto: string): { mediciones: Medicion[]; errores: string[] } {
  const lineas = texto.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  const errores: string[] = [];
  if (!lineas.length) return { mediciones: [], errores: ['CSV vacío'] };
  const sep = lineas[0].includes(';') ? ';' : lineas[0].includes('\t') ? '\t' : ',';
  const cab = lineas[0].split(sep).map((c) => c.trim().toLowerCase().replace(/^"|"$/g, ''));
  const tieneCab = cab.some((c) => /[a-z]/.test(c));
  const idx = (pat: RegExp, def: number) => { const i = cab.findIndex((c) => pat.test(c)); return tieneCab ? i : def; };
  const ix = idx(/^x/, 0), iy = idx(/^y/, 1), iz = idx(/^(z|h|altura)/, 2), ir = idx(/rssi|nivel|dbm|rsrp|potencia/, 3);
  const is = tieneCab ? cab.findIndex((c) => /servicio|banda|capa|band/.test(c)) : 4;
  const it = tieneCab ? cab.findIndex((c) => /^(t|tiempo|time|timestamp)$/.test(c)) : -1;
  if (tieneCab && (ix < 0 || iy < 0 || ir < 0)) return { mediciones: [], errores: ['Faltan columnas x, y o rssi en el encabezado'] };
  const mediciones: Medicion[] = [];
  lineas.slice(tieneCab ? 1 : 0).forEach((l, n) => {
    const c = l.split(sep);
    const m: Medicion = { x_m: NUM(c[ix]), y_m: NUM(c[iy]), z_m: iz >= 0 && c[iz] != null && c[iz] !== '' ? NUM(c[iz]) : 1, rssi_dBm: NUM(c[ir]) };
    if (is >= 0 && c[is]?.trim() && !Number.isFinite(NUM(c[is]))) m.servicio = c[is].trim().replace(/^"|"$/g, '');
    if (it >= 0 && Number.isFinite(NUM(c[it]))) m.t = NUM(c[it]);
    if ([m.x_m, m.y_m, m.z_m, m.rssi_dBm].every(Number.isFinite) && m.rssi_dBm < 30 && m.rssi_dBm > -160) mediciones.push(m);
    else errores.push(`Línea ${n + (tieneCab ? 2 : 1)} ignorada: «${l.slice(0, 60)}»`);
  });
  return { mediciones, errores };
}

/** Mensaje del escáner por WebSocket: objeto o arreglo JSON, o líneas CSV sin encabezado. */
export function parsearMensajeEscaner(data: string): Medicion[] {
  const s = data.trim();
  if (s.startsWith('{') || s.startsWith('[')) {
    try {
      const j = JSON.parse(s);
      const arr = Array.isArray(j) ? j : Array.isArray(j.puntos) ? j.puntos : [j];
      return arr.map((o: Record<string, unknown>) => ({
        x_m: Number(o.x ?? o.x_m), y_m: Number(o.y ?? o.y_m), z_m: Number(o.z ?? o.z_m ?? 1), rssi_dBm: Number(o.rssi ?? o.rssi_dBm ?? o.nivel),
        servicio: typeof (o.servicio ?? o.banda) === 'string' ? String(o.servicio ?? o.banda) : undefined,
        t: Number.isFinite(Number(o.t)) ? Number(o.t) : undefined,
      })).filter((m: Medicion) => [m.x_m, m.y_m, m.z_m, m.rssi_dBm].every(Number.isFinite));
    } catch { return []; }
  }
  return parsearCSVMediciones(s).mediciones;
}

interface P3 { x: number; y: number; z: number; v: number }
const dist = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

// ── IDW ─────────────────────────────────────────────────────────────────────────────────────────────────────────
export interface OpcionesIDW { potencia?: number; radio_m?: number }

export function idw(puntos: readonly P3[], q: { x: number; y: number; z: number }, o: OpcionesIDW = {}): number {
  const p = o.potencia ?? 2, R = o.radio_m ?? 3;
  let sw = 0, sv = 0, dmin = Infinity;
  for (const pt of puntos) {
    const d = dist(pt, q);
    if (d < 1e-6) return pt.v;
    if (d > R) continue;
    dmin = Math.min(dmin, d);
    const w = 1 / d ** p;
    sw += w; sv += w * pt.v;
  }
  if (!sw) return 0;
  // Atenuación hacia el modelo en el último tercio del radio, para no dejar un escalón en el borde.
  const atenua = Math.min(1, Math.max(0, (R - dmin) / (R / 3)));
  return (sv / sw) * atenua;
}

// ── Kriging ordinario ───────────────────────────────────────────────────────────────────────────────────────────
export interface Variograma { nugget: number; meseta: number; alcance_m: number }

export const gammaExp = (h: number, v: Variograma) => (h <= 0 ? 0 : v.nugget + (v.meseta - v.nugget) * (1 - Math.exp((-3 * h) / v.alcance_m)));

/** Variograma empírico en clases de distancia y ajuste del modelo exponencial (búsqueda en rejilla, MCP de Cressie). */
export function ajustarVariograma(puntos: readonly P3[], clases = 10): Variograma & { empirico: { h: number; gamma: number; n: number }[] } {
  const n = puntos.length;
  const media = puntos.reduce((s, p) => s + p.v, 0) / Math.max(1, n);
  const varianza = Math.max(1e-6, puntos.reduce((s, p) => s + (p.v - media) ** 2, 0) / Math.max(1, n - 1));
  let dmax = 0;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) dmax = Math.max(dmax, dist(puntos[i], puntos[j]));
  if (n < 5 || dmax <= 0) return { nugget: 0.1 * varianza, meseta: varianza, alcance_m: Math.max(1, dmax / 2), empirico: [] };
  const hmax = dmax / 2, ancho = hmax / clases;
  const acc = Array.from({ length: clases }, () => ({ s: 0, n: 0, h: 0 }));
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const h = dist(puntos[i], puntos[j]);
    if (h >= hmax) continue;
    const c = Math.min(clases - 1, Math.floor(h / ancho));
    acc[c].s += 0.5 * (puntos[i].v - puntos[j].v) ** 2; acc[c].n++; acc[c].h += h;
  }
  const empirico = acc.filter((a) => a.n > 0).map((a) => ({ h: a.h / a.n, gamma: a.s / a.n, n: a.n }));
  let mejor = { nugget: 0, meseta: varianza, alcance_m: hmax, sse: Infinity };
  for (let ia = 1; ia <= 30; ia++) {
    const a = (ia / 30) * dmax;
    for (const fn of [0, 0.05, 0.1, 0.2, 0.3, 0.5, 0.7]) for (const fm of [0.6, 0.8, 1, 1.2, 1.5]) {
      const v = { nugget: fn * varianza * fm, meseta: varianza * fm, alcance_m: a };
      let sse = 0;
      for (const e of empirico) { const g = gammaExp(e.h, v); sse += (e.n * (e.gamma - g) ** 2) / Math.max(g * g, 1e-9); }
      if (sse < mejor.sse) mejor = { ...v, sse };
    }
  }
  return { nugget: mejor.nugget, meseta: mejor.meseta, alcance_m: mejor.alcance_m, empirico };
}

/** Inversa por Gauss-Jordan con pivoteo parcial (matriz densa, n ≤ ~300). */
export function invertir(A: number[][]): number[][] {
  const n = A.length;
  const M = A.map((f, i) => [...f, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    if (Math.abs(M[piv][c]) < 1e-12) throw new Error('Sistema de kriging singular (puntos repetidos)');
    [M[c], M[piv]] = [M[piv], M[c]];
    const d = M[c][c];
    for (let k = 0; k < 2 * n; k++) M[c][k] /= d;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c];
      if (f) for (let k = 0; k < 2 * n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((f) => f.slice(n));
}

export interface Kriging {
  variograma: Variograma;
  estimar(q: { x: number; y: number; z: number }): number;
  varianza(q: { x: number; y: number; z: number }): number;
  /** Errores de validación cruzada dejando uno fuera (dB). */
  errorLOO: number[];
}

/** Kriging ordinario del residuo. Con más de `maxPuntos` mediciones se usan las más recientes. */
export function crearKriging(puntosIn: readonly P3[], vario?: Variograma, maxPuntos = 250): Kriging {
  const puntos = puntosIn.length > maxPuntos ? puntosIn.slice(-maxPuntos) : [...puntosIn];
  const n = puntos.length;
  if (n < 2) throw new Error('Kriging requiere al menos 2 mediciones');
  const v = vario ?? ajustarVariograma(puntos);
  // Sistema [Γ 1; 1ᵀ 0][λ; μ] = [γ0; 1], con γ(0) = 0 en la diagonal (interpolador exacto).
  const K: number[][] = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: n + 1 }, (_, j) => {
    if (i === n && j === n) return 0;
    if (i === n || j === n) return 1;
    return gammaExp(dist(puntos[i], puntos[j]), v);
  }));
  const Ki = invertir(K);
  const z = [...puntos.map((p) => p.v), 0];
  const a = Ki.map((f) => f.reduce((s, kij, j) => s + kij * z[j], 0));
  const errorLOO = puntos.map((_, i) => a[i] / Ki[i][i]);
  return {
    variograma: v,
    errorLOO,
    estimar(q) {
      let s = a[n];
      for (let i = 0; i < n; i++) s += a[i] * gammaExp(dist(puntos[i], q), v);
      return s;
    },
    varianza(q) {
      const g = [...puntos.map((p) => gammaExp(dist(p, q), v)), 1];
      let s = 0;
      for (let i = 0; i <= n; i++) { let t = 0; for (let j = 0; j <= n; j++) t += Ki[i][j] * g[j]; s += g[i] * t; }
      return Math.max(0, s);
    },
  };
}

// ── Fusión con el modelo ────────────────────────────────────────────────────────────────────────────────────────
export type MetodoFusion = 'idw' | 'kriging';

export interface ResultadoFusion {
  nivel: Float32Array;
  residuos: { x_m: number; y_m: number; z_m: number; medido: number; modelo: number; residuo: number }[];
  sesgo_dB: number;
  rmseModelo_dB: number;
  /** Validación cruzada dejando uno fuera, tras la fusión. */
  rmseFusionLOO_dB: number;
  metodo: MetodoFusion;
  variograma?: Variograma;
}

const rmse = (e: number[]) => Math.sqrt(e.reduce((s, x) => s + x * x, 0) / Math.max(1, e.length));

/** Fusiona mediciones (de un servicio) con el campo del modelo. */
export function fusionarMediciones(campo: Campo3D, medicionesIn: readonly Medicion[], metodo: MetodoFusion = 'kriging', o: OpcionesIDW = {}): ResultadoFusion {
  const mediciones = medicionesIn.filter((m) => !m.servicio || m.servicio === campo.servicio);
  if (!mediciones.length) throw new Error('No hay mediciones para esta capa');
  const residuos = mediciones.map((m) => {
    const modelo = nivelEnPunto(campo, m.x_m, m.y_m, m.z_m);
    return { x_m: m.x_m, y_m: m.y_m, z_m: m.z_m, medido: m.rssi_dBm, modelo, residuo: m.rssi_dBm - modelo };
  }).filter((r) => Number.isFinite(r.modelo));
  const pts: P3[] = residuos.map((r) => ({ x: r.x_m, y: r.y_m, z: r.z_m, v: r.residuo }));
  const e = residuos.map((r) => r.residuo);
  const sesgo = e.reduce((s, x) => s + x, 0) / Math.max(1, e.length);
  const esc = campo.celda_m / campo.celda_px;
  const nivel = new Float32Array(campo.nivel.length);
  let estimar: (q: { x: number; y: number; z: number }) => number;
  let loo: number[];
  let variograma: Variograma | undefined;
  if (metodo === 'kriging' && pts.length >= 3) {
    const k = crearKriging(pts);
    estimar = k.estimar; loo = k.errorLOO; variograma = k.variograma;
  } else {
    estimar = (q) => idw(pts, q, o);
    loo = pts.map((p, i) => p.v - idw(pts.filter((_, j) => j !== i), p, o));
  }
  for (let iz = 0; iz < campo.nz; iz++) for (let j = 0; j < campo.ny; j++) for (let i = 0; i < campo.nx; i++) {
    const k = (iz * campo.ny + j) * campo.nx + i;
    const q = { x: (campo.x0 + (i + 0.5) * campo.celda_px) * esc, y: (campo.y0 + (j + 0.5) * campo.celda_px) * esc, z: campo.alturas_m[iz] };
    nivel[k] = campo.nivel[k] + estimar(q);
  }
  return { nivel, residuos, sesgo_dB: sesgo, rmseModelo_dB: rmse(e), rmseFusionLOO_dB: rmse(loo), metodo: metodo === 'kriging' && pts.length >= 3 ? 'kriging' : 'idw', variograma };
}

/** Cliente de WebSocket del escáner: llama a `alRecibir` con cada lote; devuelve la función para cerrar. */
export function conectarEscaner(
  url: string, alRecibir: (m: Medicion[]) => void, alCambiarEstado: (e: 'conectando' | 'abierto' | 'cerrado' | 'error', detalle?: string) => void,
  Fabrica: typeof WebSocket = WebSocket,
): () => void {
  if (!/^wss?:\/\//i.test(url)) { alCambiarEstado('error', 'La URL debe empezar con ws:// o wss://'); return () => {}; }
  alCambiarEstado('conectando');
  let ws: WebSocket;
  try { ws = new Fabrica(url); } catch (e) { alCambiarEstado('error', (e as Error).message); return () => {}; }
  ws.onopen = () => alCambiarEstado('abierto');
  ws.onerror = () => alCambiarEstado('error', 'Error de conexión (¿página https con ws:// no local?)');
  ws.onclose = () => alCambiarEstado('cerrado');
  ws.onmessage = (ev) => { const m = parsearMensajeEscaner(typeof ev.data === 'string' ? ev.data : ''); if (m.length) alRecibir(m); };
  return () => { try { ws.close(); } catch { /* ya cerrado */ } };
}
