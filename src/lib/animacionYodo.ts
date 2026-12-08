/**
 * Tarea 125 (continuación, 06-12-2026): cuadros para ANIMAR los días posteriores al I-131 en el mapa de
 * dosis del cuarto. Cada cuadro = la malla de tasa de dosis (μSv/h) con las fuentes del instante
 * (paciente que decae y se vacía, excretas en sanitario y tanque) + la dosis acumulada en puntos de interés.
 *
 * Muros (08-12-2026, S71): cada muro es un segmento con material y espesor. Si el rayo fuente → punto
 * cruza el muro, la tasa se multiplica por su transmisión de banda ancha (I-131, Lu-177, Tc-99m:
 * `transmisionTerapia.ts`, Archer, JACMP 2025; PET: TG-108). Se usa el espesor normal, sin alargarlo
 * por oblicuidad: es conservador (sobreestima la dosis detrás del muro). Con `margen_m` la malla se
 * extiende fuera del cuarto para ver el pasillo y los cuartos vecinos. Sin muros, igual que antes
 * (cota superior). Fuentes puntuales (ley del inverso del cuadrado; < 0.1 m se omite).
 * Investigación; no sustituye la memoria analítica firmada.
 */
import { calculateDoseAtPoint, materialPET, RADIONUCLIDOS_MALLA } from './mallaNuclear';
import { transmisionPET } from './calculadorasNormativas';
import { esNuclidoTerapia, transmisionTerapia } from './transmisionTerapia';
import {
  type CasoEspecial, type ParametrosBiocinetica, type PosicionesCuarto,
  enCuerpo, fuentesDelInstante, horizonteDias, simularBiocinetica,
} from './biocineticaYodo';

export interface RectanguloCuarto { x0: number; x1: number; y0: number; y1: number }

export interface PuntoInteres { nombre: string; x: number; y: number }

/** Muro del cuarto como segmento (m), con material ('concreto', 'plomo', 'acero'…) y espesor (mm). */
export interface MuroCuarto {
  nombre: string;
  x0: number; y0: number; x1: number; y1: number;
  material: string;
  espesor_mm: number;
}

export interface CuadroYodo {
  t_h: number;
  /** Tasa de dosis en la malla, fila por fila (iy * nx + ix), μSv/h. */
  tasa: Float64Array;
  /** Actividad que sigue en el cuerpo y en excretas (MBq). */
  cuerpo_MBq: number;
  excretas_MBq: number;
  /** Tasa (μSv/h) y dosis acumulada desde t = 0 (μSv) en cada punto de interés. */
  puntos: { nombre: string; tasa: number; acumulada: number }[];
}

export interface AnimacionYodo {
  nx: number; ny: number; cuarto: RectanguloCuarto;
  /** Zona que cubre la malla: el cuarto más `margen_m` por lado. */
  zona: RectanguloCuarto;
  muros: MuroCuarto[];
  /** true si algún muro es de un material sin datos de banda ancha (se trató como transparente). */
  muroSinDatos: boolean;
  dias: number; cuadros: CuadroYodo[];
}

export interface OpcionesAnimacion {
  cuarto: RectanguloCuarto;
  posiciones: PosicionesCuarto;
  puntos?: PuntoInteres[];
  nx?: number;
  ny?: number;
  /** Horas entre cuadros (por omisión 2 h: 85 cuadros en 7 días). */
  cadaH?: number;
  caso?: CasoEspecial | null;
  largo?: 15 | 30;
  fraccionEnTanque?: number;
  muros?: MuroCuarto[];
  /** Metros que la malla se extiende fuera del cuarto por cada lado (por omisión 0). */
  margen_m?: number;
}

/** ¿El segmento a→b cruza el segmento c→d (cruce propio, sin tocar extremos de a→b)? */
export function cruza(
  ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number,
): boolean {
  const rx = bx - ax, ry = by - ay, sx = dx - cx, sy = dy - cy;
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-12) return false; // paralelos
  const qx = cx - ax, qy = cy - ay;
  const t = (qx * sy - qy * sx) / den;
  const u = (qx * ry - qy * rx) / den;
  return t > 1e-9 && t < 1 - 1e-9 && u >= 0 && u <= 1;
}

/** Transmisión de los muros que cruza el rayo fuente → punto para un nucleido (1 si ninguno). */
export function transmisionMuros(
  nuclido: string, fx: number, fy: number, px: number, py: number, muros: MuroCuarto[],
): { t: number; sinDatos: boolean } {
  let t = 1, sinDatos = false;
  const pet = RADIONUCLIDOS_MALLA[nuclido]?.pet511 ?? false;
  for (const m of muros) {
    if (!cruza(fx, fy, px, py, m.x0, m.y0, m.x1, m.y1)) continue;
    const mat = materialPET(m.material);
    if (mat && pet) t *= transmisionPET(mat, m.espesor_mm);
    else if (mat && esNuclidoTerapia(nuclido)) t *= transmisionTerapia(nuclido, mat, m.espesor_mm);
    else sinDatos = true;
  }
  return { t, sinDatos };
}

/** Tasa (μSv/h) de las fuentes del instante en (x, y), atenuada por los muros que cruce cada rayo. */
function tasaEn(
  x: number, y: number, fuentes: ReturnType<typeof fuentesDelInstante>, muros: MuroCuarto[],
  aviso: { sinDatos: boolean },
): number {
  if (muros.length === 0) return calculateDoseAtPoint(x, y, fuentes, []).doseRate;
  let total = 0;
  for (const f of fuentes) {
    const r = calculateDoseAtPoint(x, y, [f], []).doseRate;
    if (r === 0) continue;
    const m = transmisionMuros(f.nuclide, f.x, f.y, x, y, muros);
    if (m.sinDatos) aviso.sinDatos = true;
    total += r * m.t;
  }
  return total;
}

export function animarYodo(p: ParametrosBiocinetica, o: OpcionesAnimacion): AnimacionYodo {
  const nx = o.nx ?? 40, ny = o.ny ?? 40, cadaH = o.cadaH ?? 2;
  if (nx < 2 || ny < 2) throw new Error('la malla necesita al menos 2×2 puntos');
  if (!(cadaH > 0)) throw new Error('cadaH debe ser > 0');
  const dias = horizonteDias(o.caso ?? null, o.largo ?? 15);
  // Integración de dosis con la trayectoria horaria (más fina que los cuadros).
  const tray = simularBiocinetica(p, dias * 24, 0.02, 1);
  const margen = o.margen_m ?? 0;
  if (!(margen >= 0)) throw new Error('margen_m debe ser ≥ 0');
  const zona = { x0: o.cuarto.x0 - margen, x1: o.cuarto.x1 + margen, y0: o.cuarto.y0 - margen, y1: o.cuarto.y1 + margen };
  const { x0, x1, y0, y1 } = zona;
  const muros = o.muros ?? [];
  const aviso = { sinDatos: false };
  const puntos = o.puntos ?? [];
  const acumulada = puntos.map(() => 0);
  let previa = puntos.map(() => 0);
  const cuadros: CuadroYodo[] = [];
  const cada = Math.max(1, Math.round(cadaH));
  tray.forEach((e, i) => {
    const fuentes = fuentesDelInstante(e, o.posiciones, o.fraccionEnTanque ?? 0.9);
    const ahora = puntos.map((q) => tasaEn(q.x, q.y, fuentes, muros, aviso));
    if (i > 0) {
      const dt = e.t_h - tray[i - 1].t_h;
      ahora.forEach((r, k) => { acumulada[k] += 0.5 * (r + previa[k]) * dt; }); // trapecio
    }
    previa = ahora;
    if (i % cada !== 0 && i !== tray.length - 1) return;
    const tasa = new Float64Array(nx * ny);
    for (let iy = 0; iy < ny; iy++) {
      const y = y0 + (iy / (ny - 1)) * (y1 - y0);
      for (let ix = 0; ix < nx; ix++) {
        const x = x0 + (ix / (nx - 1)) * (x1 - x0);
        tasa[iy * nx + ix] = tasaEn(x, y, fuentes, muros, aviso);
      }
    }
    cuadros.push({
      t_h: e.t_h,
      tasa,
      cuerpo_MBq: enCuerpo(e),
      excretas_MBq: e.orina + e.heces,
      puntos: puntos.map((q, k) => ({ nombre: q.nombre, tasa: ahora[k], acumulada: acumulada[k] })),
    });
  });
  return { nx, ny, cuarto: o.cuarto, zona, muros, muroSinDatos: aviso.sinDatos, dias, cuadros };
}

/**
 * Muros del cuarto de ejemplo, SINTÉTICOS: concreto de 150 mm y puerta con 3 mm de plomo en el muro sur
 * (x de 1 a 2 m). No son el diseño de ningún cuarto real.
 */
export const MUROS_EJEMPLO: MuroCuarto[] = [
  { nombre: 'Muro norte', x0: -3, y0: 3, x1: 3, y1: 3, material: 'concreto', espesor_mm: 150 },
  { nombre: 'Muro este', x0: 3, y0: 3, x1: 3, y1: -3, material: 'concreto', espesor_mm: 150 },
  { nombre: 'Muro oeste', x0: -3, y0: -3, x1: -3, y1: 3, material: 'concreto', espesor_mm: 150 },
  { nombre: 'Muro sur (oeste)', x0: -3, y0: -3, x1: 1, y1: -3, material: 'concreto', espesor_mm: 150 },
  { nombre: 'Puerta', x0: 1, y0: -3, x1: 2, y1: -3, material: 'plomo', espesor_mm: 3 },
  { nombre: 'Muro sur (este)', x0: 2, y0: -3, x1: 3, y1: -3, material: 'concreto', espesor_mm: 150 },
];

/** Cuarto de ejemplo SINTÉTICO (6 × 6 m): cama a la izquierda, sanitario arriba a la derecha. */
export const CUARTO_EJEMPLO: {
  cuarto: RectanguloCuarto; posiciones: PosicionesCuarto; puntos: PuntoInteres[];
  muros: MuroCuarto[]; margen_m: number;
} = {
  muros: MUROS_EJEMPLO,
  margen_m: 1.5,
  cuarto: { x0: -3, x1: 3, y0: -3, y1: 3 },
  posiciones: {
    cuello: { x: -1.5, y: 0.5 }, abdomen: { x: -1.5, y: 0 }, pelvis: { x: -1.5, y: -0.4 },
    sanitario: { x: 2.2, y: 2.2 }, tanque: null,
  },
  puntos: [
    { nombre: 'Silla del acompañante (1 m)', x: -0.5, y: 0 },
    { nombre: 'Puerta (3 m)', x: 1.5, y: -2.5 },
    { nombre: 'Pasillo, tras la puerta', x: 1.5, y: -3.5 },
    { nombre: 'Cuarto vecino (oeste)', x: -3.5, y: 0 },
  ],
};
