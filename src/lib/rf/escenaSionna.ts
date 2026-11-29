/**
 * Puente con Sionna RT (trazado de rayos de NVIDIA, Apache-2.0) y otras mallas externas para el Mapa RF 3D
 * (bandera VITE_RF_SIONNA_MEDICIONES, apagada por omisión). Documentación: docs/RF-SIONNA-RT.md.
 *
 *  1. `escenaParaSionna` exporta la escena esquemática (muros con capas, plafón, losas, emisores por servicio y la malla
 *     del mapa) en metros, en el formato que lee `herramientas/sionna_rt/escena_cuarto.py`.
 *  2. `parsearMallaExterna` lee el CSV que devuelve el script (x_m, y_m, z_m, nivel_dBm, servicio, fuente). Sirve para
 *     cualquier otra herramienta (Wireless InSite, openEMS, un escaneo) que exporte esas columnas.
 *  3. `compararMallaConModelo` compara la malla externa con el campo multi-pared (sesgo, RMSE, MAE, percentil 90 y
 *     acuerdo de la clase de cobertura buena / marginal / sin servicio).
 *
 * Sionna marca con −200 dBm las celdas a las que no llega ningún rayo (dentro del cuarto plomado sin juntas): esas
 * celdas no entran en el sesgo ni el RMSE, sólo en el acuerdo de clase («sin servicio»).
 */
import type { ServicioRF } from './bandasRF';
import { nivelEnPunto, type Campo3D, type Envolvente, type EmisorExterior, type EmisorInterior, type ParedRF3D } from './campoRF3D';
import type { JuntaRF } from './fugaJuntas';

export interface EscenaSionna {
  version: 1;
  nombre: string;
  generado: string;
  unidades: 'm';
  ejes: string;
  techo_m: number;
  huella: { x0: number; y0: number; x1: number; y1: number };
  losaTecho: Envolvente['losaTecho'];
  losaPiso: Envolvente['losaPiso'];
  paredes: { id: string; nombre: string; x1: number; y1: number; x2: number; y2: number; altura_m?: number; capas: { material: string; espesor_mm: number }[] }[];
  emisores: (
    | { servicio: string; f_MHz: number; tipo: 'interior'; x_m: number; y_m: number; z_m: number; pire_dBm: number; perdidaCuerpo_dB: number }
    | { servicio: string; f_MHz: number; tipo: 'exterior'; azimut_deg: number; elevacion_deg: number; nivelFachada_dBm: number; perdidaCuerpo_dB: number }
  )[];
  malla: { x0_m: number; y0_m: number; x1_m: number; y1_m: number; celda_m: number; alturas_m: number[] };
  juntas?: JuntaRF[];
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;

export interface EntradaEscena {
  nombre: string;
  paredes: readonly ParedRF3D[];
  escala_m_px: number;
  envolvente: Envolvente;
  emisores: { servicio: ServicioRF; f_MHz?: number; interior?: EmisorInterior | null; exterior?: EmisorExterior | null }[];
  /** Malla del campo (para usar exactamente las mismas celdas que el modelo). */
  campo: Pick<Campo3D, 'x0' | 'y0' | 'nx' | 'ny' | 'celda_px' | 'celda_m' | 'alturas_m' | 'huella'>;
  juntas?: readonly JuntaRF[];
  fecha?: string;
}

export function escenaParaSionna(e: EntradaEscena): EscenaSionna {
  const esc = e.escala_m_px;
  const c = e.campo;
  return {
    version: 1,
    nombre: e.nombre,
    generado: e.fecha ?? new Date().toISOString().slice(0, 10),
    unidades: 'm',
    ejes: 'x hacia la derecha del plano, y hacia abajo del plano (como RadShield), z hacia arriba; origen del plano',
    techo_m: e.envolvente.techo_m,
    huella: { x0: r3(c.huella.x0 * esc), y0: r3(c.huella.y0 * esc), x1: r3(c.huella.x1 * esc), y1: r3(c.huella.y1 * esc) },
    losaTecho: e.envolvente.losaTecho,
    losaPiso: e.envolvente.losaPiso,
    paredes: e.paredes.map((w) => ({
      id: w.id, nombre: w.nombre, x1: r3(w.x1 * esc), y1: r3(w.y1 * esc), x2: r3(w.x2 * esc), y2: r3(w.y2 * esc),
      ...(w.altura_m ? { altura_m: w.altura_m } : {}),
      capas: w.barrera.capas.map((k) => ({ material: k.material, espesor_mm: k.espesor_mm })),
    })),
    emisores: e.emisores.flatMap(({ servicio: s, f_MHz, interior, exterior }) => {
      const f = f_MHz ?? s.f_MHz;
      const out: EscenaSionna['emisores'] = [];
      if (interior) out.push({ servicio: s.id, f_MHz: f, tipo: 'interior', x_m: r3(interior.x * esc), y_m: r3(interior.y * esc), z_m: interior.z_m, pire_dBm: interior.pire_dBm, perdidaCuerpo_dB: s.perdidaCuerpo_dB });
      if (exterior) out.push({ servicio: s.id, f_MHz: f, tipo: 'exterior', azimut_deg: exterior.azimut_deg, elevacion_deg: exterior.elevacion_deg, nivelFachada_dBm: exterior.nivelFachada_dBm, perdidaCuerpo_dB: s.perdidaCuerpo_dB });
      return out;
    }),
    malla: {
      x0_m: r3(c.x0 * esc), y0_m: r3(c.y0 * esc), x1_m: r3((c.x0 + c.nx * c.celda_px) * esc), y1_m: r3((c.y0 + c.ny * c.celda_px) * esc),
      celda_m: c.celda_m, alturas_m: [...c.alturas_m],
    },
    ...(e.juntas?.length ? { juntas: e.juntas.map((j) => ({ ...j })) } : {}),
  };
}

export interface PuntoMalla { x_m: number; y_m: number; z_m: number; nivel_dBm: number; servicio: string; fuente: string }

/** Nivel con el que Sionna marca «ningún rayo llegó». */
export const SIN_RAYOS_DBM = -200;

/** CSV de malla externa: x_m,y_m,z_m,nivel_dBm,servicio[,fuente]. Acepta «,», «;» o tabulador y comentarios con #. */
export function parsearMallaExterna(texto: string): { puntos: PuntoMalla[]; errores: string[]; fuente: string } {
  const lineas = texto.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const comentario = lineas.find((l) => l.startsWith('#')) ?? '';
  const datos = lineas.filter((l) => !l.startsWith('#'));
  if (!datos.length) return { puntos: [], errores: ['CSV vacío'], fuente: '' };
  const sep = datos[0].includes(';') ? ';' : datos[0].includes('\t') ? '\t' : ',';
  const cab = datos[0].split(sep).map((c) => c.trim().toLowerCase());
  const tieneCab = cab.some((c) => /[a-z]/.test(c) && !/^-?\d/.test(c));
  const col = (pat: RegExp, def: number) => (tieneCab ? cab.findIndex((c) => pat.test(c)) : def);
  const ix = col(/^x/, 0), iy = col(/^y/, 1), iz = col(/^(z|h|altura)/, 2), iv = col(/nivel|dbm|rss|potencia/, 3), is = col(/servicio|capa|banda/, 4), iF = col(/fuente|origen/, 5);
  if (ix < 0 || iy < 0 || iv < 0) return { puntos: [], errores: ['Faltan columnas x, y o nivel en el encabezado'], fuente: comentario };
  const errores: string[] = [];
  const puntos: PuntoMalla[] = [];
  datos.slice(tieneCab ? 1 : 0).forEach((l, n) => {
    const c = l.split(sep).map((v) => v.trim());
    const num = (k: number) => (k >= 0 && c[k] !== undefined && c[k] !== '' ? Number(c[k]) : Number.NaN);
    const p: PuntoMalla = { x_m: num(ix), y_m: num(iy), z_m: iz >= 0 && c[iz] ? num(iz) : 1, nivel_dBm: num(iv), servicio: is >= 0 ? (c[is] ?? '') : '', fuente: iF >= 0 ? (c[iF] ?? '') : '' };
    if ([p.x_m, p.y_m, p.z_m, p.nivel_dBm].every(Number.isFinite) && p.nivel_dBm <= 40) puntos.push(p);
    else if (errores.length < 20) errores.push(`Línea ${n + (tieneCab ? 2 : 1)} ignorada: «${l.slice(0, 60)}»`);
  });
  return { puntos, errores, fuente: comentario.replace(/^#\s*/, '') };
}

export interface ComparacionMalla {
  servicio: string;
  n: number;
  /** Celdas donde la malla externa no tiene señal (sin rayos). */
  nSinSenal: number;
  /** externa − modelo (dB), sólo celdas con señal en ambas. */
  sesgo_dB: number;
  rmse_dB: number;
  mae_dB: number;
  p90AbsDif_dB: number;
  /** Fracción de celdas con la misma clase (buena / marginal / sin servicio). */
  acuerdoClase: number;
  /** Matriz de confusión [clase modelo][clase externa], 0 = sin servicio, 1 = marginal, 2 = buena. */
  confusion: number[][];
  diferencias: { x_m: number; y_m: number; z_m: number; externo: number; modelo: number; dif: number }[];
}

const clase = (v: number, umbral: number, margen: number) => (v >= umbral + margen ? 2 : v >= umbral ? 1 : 0);

/** Compara una malla externa (un servicio) con el campo del modelo (nivel opcional: p. ej. con juntas o fusionado). */
export function compararMallaConModelo(campo: Campo3D, puntos: readonly PuntoMalla[], nivel: Float32Array = campo.nivel): ComparacionMalla {
  const sel = puntos.filter((p) => !p.servicio || p.servicio === campo.servicio);
  const confusion = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  const diferencias: ComparacionMalla['diferencias'] = [];
  let nSin = 0, acuerdo = 0, n = 0;
  for (const p of sel) {
    const modelo = nivelEnPunto(campo, p.x_m, p.y_m, p.z_m, nivel);
    if (!Number.isFinite(modelo)) continue;
    n++;
    const sinSenal = p.nivel_dBm <= SIN_RAYOS_DBM + 1;
    const cm = clase(modelo, campo.umbral_dBm, campo.margen_dB);
    const ce = sinSenal ? 0 : clase(p.nivel_dBm, campo.umbral_dBm, campo.margen_dB);
    confusion[cm][ce]++;
    if (cm === ce) acuerdo++;
    if (sinSenal) { nSin++; continue; }
    diferencias.push({ x_m: p.x_m, y_m: p.y_m, z_m: p.z_m, externo: p.nivel_dBm, modelo, dif: p.nivel_dBm - modelo });
  }
  const d = diferencias.map((x) => x.dif);
  const m = d.length || 1;
  const abs = d.map(Math.abs).sort((a, b) => a - b);
  return {
    servicio: campo.servicio, n, nSinSenal: nSin,
    sesgo_dB: d.reduce((s, x) => s + x, 0) / m,
    rmse_dB: Math.sqrt(d.reduce((s, x) => s + x * x, 0) / m),
    mae_dB: abs.reduce((s, x) => s + x, 0) / m,
    p90AbsDif_dB: abs.length ? abs[Math.min(abs.length - 1, Math.floor(0.9 * abs.length))] : Number.NaN,
    acuerdoClase: n ? acuerdo / n : Number.NaN,
    confusion, diferencias,
  };
}
