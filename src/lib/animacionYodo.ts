/**
 * Tarea 125 (continuación, 06-12-2026): cuadros para ANIMAR los días posteriores al I-131 en el mapa de
 * dosis del cuarto. Cada cuadro = la malla de tasa de dosis (μSv/h) con las fuentes del instante
 * (paciente que decae y se vacía, excretas en sanitario y tanque) + la dosis acumulada en puntos de interés.
 *
 * Sin muros en la animación: se llama a `calculateDoseAtPoint` sin barreras, así que la malla es la cota
 * superior. Desde el 08-12-2026 la malla ya acredita barreras de plomo, concreto y acero para I-131
 * (`transmisionTerapia.ts`, Archer, JACMP 2025); falta pasar los muros del cuarto a la animación. Fuentes puntuales (ley del inverso del cuadrado; < 0.1 m se omite).
 * Investigación; no sustituye la memoria analítica firmada.
 */
import { calculateDoseAtPoint } from './mallaNuclear';
import {
  type CasoEspecial, type ParametrosBiocinetica, type PosicionesCuarto,
  enCuerpo, fuentesDelInstante, horizonteDias, simularBiocinetica,
} from './biocineticaYodo';

export interface RectanguloCuarto { x0: number; x1: number; y0: number; y1: number }

export interface PuntoInteres { nombre: string; x: number; y: number }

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
  nx: number; ny: number; cuarto: RectanguloCuarto; dias: number; cuadros: CuadroYodo[];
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
}

/** Tasa (μSv/h) de las fuentes del instante en (x, y), sin barreras. */
function tasaEn(x: number, y: number, fuentes: ReturnType<typeof fuentesDelInstante>): number {
  return calculateDoseAtPoint(x, y, fuentes, []).doseRate;
}

export function animarYodo(p: ParametrosBiocinetica, o: OpcionesAnimacion): AnimacionYodo {
  const nx = o.nx ?? 40, ny = o.ny ?? 40, cadaH = o.cadaH ?? 2;
  if (nx < 2 || ny < 2) throw new Error('la malla necesita al menos 2×2 puntos');
  if (!(cadaH > 0)) throw new Error('cadaH debe ser > 0');
  const dias = horizonteDias(o.caso ?? null, o.largo ?? 15);
  // Integración de dosis con la trayectoria horaria (más fina que los cuadros).
  const tray = simularBiocinetica(p, dias * 24, 0.02, 1);
  const { x0, x1, y0, y1 } = o.cuarto;
  const puntos = o.puntos ?? [];
  const acumulada = puntos.map(() => 0);
  let previa = puntos.map(() => 0);
  const cuadros: CuadroYodo[] = [];
  const cada = Math.max(1, Math.round(cadaH));
  tray.forEach((e, i) => {
    const fuentes = fuentesDelInstante(e, o.posiciones, o.fraccionEnTanque ?? 0.9);
    const ahora = puntos.map((q) => tasaEn(q.x, q.y, fuentes));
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
        tasa[iy * nx + ix] = tasaEn(x, y, fuentes);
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
  return { nx, ny, cuarto: o.cuarto, dias, cuadros };
}

/** Cuarto de ejemplo SINTÉTICO (6 × 6 m): cama a la izquierda, sanitario arriba a la derecha. */
export const CUARTO_EJEMPLO: { cuarto: RectanguloCuarto; posiciones: PosicionesCuarto; puntos: PuntoInteres[] } = {
  cuarto: { x0: -3, x1: 3, y0: -3, y1: 3 },
  posiciones: {
    cuello: { x: -1.5, y: 0.5 }, abdomen: { x: -1.5, y: 0 }, pelvis: { x: -1.5, y: -0.4 },
    sanitario: { x: 2.2, y: 2.2 }, tanque: null,
  },
  puntos: [
    { nombre: 'Silla del acompañante (1 m)', x: -0.5, y: 0 },
    { nombre: 'Puerta (3 m)', x: 1.5, y: -2.5 },
  ],
};
