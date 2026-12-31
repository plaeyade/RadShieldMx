/**
 * PR-08 (auditoría de protección radiológica, 31-12-2026) — toda franja sin blindaje exige
 * justificación geométrica ESCRITA.
 *
 * El hallazgo: varios muros de cuartos de hospitalización se proyectaron con el blindaje arrancando
 * a 0.60 m del piso, con una «franja sin blindaje de 0.00 a 0.60 m» y sin una sola línea que
 * justificara por geometría por qué ahí no hace falta. Frente a eso, la práctica normativa es que
 * la barrera vaya del PISO a por lo menos 2.1 m sobre el piso del área protegida (NCRP 147 §4.3;
 * NCRP 151 §4), con traslape en losa y piso.
 *
 * Por qué una franja baja no es inocua: el motor evalúa el punto protegido en la altura ocupada más
 * cercana a la fuente, de 0 a `ALTURA_OCUPACION_MAX_M` (1.7 m). Una franja de 0.00 a 0.60 m cae
 * entera dentro de esa altura, y es justo la altura del tronco de una persona ACOSTADA o sentada al
 * otro lado del muro, o de cualquiera en un nivel inferior. La línea directa fuente → franja →
 * ocupación vecina queda sin atenuar, y el cálculo de espesor del muro —que es un cálculo de
 * transmisión a través del muro— no la ve: por esa franja no hay muro que atravesar.
 *
 * El mecanismo es el mismo que el del factor de ocupación de PR-07 (`factorOcupacionEfectivo` en
 * `ncrpOccupancy.ts`, ya fusionado): un apartamiento del valor normativo no se aplica por omisión,
 * exige justificación escrita y, sin ella, el motor se repliega al criterio normativo y avisa.
 *
 * Este módulo NO reclasifica ningún muro ni cambia ningún proyecto guardado: una barrera que no
 * declara su extensión vertical (`alturaInicioBlindaje_m` / `alturaFinBlindaje_m`) se comporta
 * exactamente como antes, sin aviso. Asignar la extensión real a cada muro es decisión del ESR.
 *
 * Referencias: NCRP 147 §4.3 (piso a 2.1 m); NCRP 151 §4.
 */
import { ALTURA_OCUPACION_MAX_M } from '@/lib/shieldingMath';
import { JUSTIFICACION_MINIMA_CARACTERES } from '@/lib/ncrpOccupancy';

/** Altura mínima del borde superior del blindaje sobre el piso del área protegida (m). NCRP 147 §4.3. */
export const ALTURA_BLINDAJE_MIN_M = 2.1;

/** Altura del arranque del blindaje que la práctica normativa da por supuesta: el piso. */
export const ALTURA_ARRANQUE_NORMATIVA_M = 0;

/** Tolerancia (m) para no marcar franjas por redondeo de captura del plano. */
export const TOLERANCIA_FRANJA_M = 0.005;

export interface BarreraConAlturas {
  name?: string;
  /** Altura (m) sobre el piso a la que ARRANCA el blindaje instalado. Sin declarar: se supone el piso. */
  alturaInicioBlindaje_m?: number;
  /** Altura (m) sobre el piso a la que TERMINA el blindaje instalado. Sin declarar: se supone ≥ 2.1 m. */
  alturaFinBlindaje_m?: number;
  /** Justificación geométrica ESCRITA de la franja sin blindaje (≥ 20 caracteres). */
  franjaSinBlindajeJustificacion?: string;
}

export interface CoberturaVerticalBarrera {
  /** `true` si la barrera declara su extensión vertical; si no, el comportamiento es el de siempre. */
  declarada: boolean;
  alturaInicio_m: number;
  alturaFin_m: number;
  /** Franja sin blindaje bajo el arranque (m), de 0 a `alturaInicio_m`. */
  franjaInferior_m: number;
  /** Franja sin blindaje sobre el remate (m), de `alturaFin_m` a 2.1 m. */
  franjaSuperior_m: number;
  /** `true` si la franja inferior cae dentro de la altura ocupada (0–1.7 m). */
  franjaInferiorEnAlturaOcupada: boolean;
  /** `true` si el blindaje va de piso a ≥ 2.1 m, sin franjas. */
  cubreDePisoAMinimo: boolean;
  /** `true` si hay franja y la justificación escrita NO alcanza: el resultado NO es aceptable. */
  rechazado: boolean;
  /** Justificación escrita aceptada, o `null`. */
  justificacion: string | null;
  /** Aviso de auditoría en español, o `null` si no hay nada que advertir. */
  aviso: string | null;
  referencias: string[];
}

const REFERENCIAS = ['NCRP 147 §4.3', 'NCRP 151 §4'];

/** Redondeo a centímetro para los mensajes. */
const cm = (m: number) => m.toFixed(2);

/**
 * Cobertura vertical efectiva de una barrera y su aviso de auditoría.
 *
 * - Sin extensión vertical declarada: `declarada: false`, sin aviso (ningún proyecto guardado cambia).
 * - De piso a ≥ 2.1 m: conforme, sin aviso.
 * - Con franja y SIN justificación escrita suficiente: `rechazado: true` y aviso de error. La franja
 *   no se «corrige» sola: el espesor del muro no sustituye al blindaje que falta en la franja.
 * - Con franja y justificación escrita: `rechazado: false` y aviso que deja constancia de cuál es.
 */
export function coberturaVerticalEfectiva(b: BarreraConAlturas): CoberturaVerticalBarrera {
  const inicioDeclarado = Number.isFinite(b.alturaInicioBlindaje_m) ? (b.alturaInicioBlindaje_m as number) : null;
  const finDeclarado = Number.isFinite(b.alturaFinBlindaje_m) ? (b.alturaFinBlindaje_m as number) : null;
  const declarada = inicioDeclarado !== null || finDeclarado !== null;

  const alturaInicio_m = inicioDeclarado ?? ALTURA_ARRANQUE_NORMATIVA_M;
  const alturaFin_m = finDeclarado ?? ALTURA_BLINDAJE_MIN_M;
  const nombre = b.name ? `«${b.name}»` : 'la barrera';

  if (!declarada) {
    return {
      declarada: false,
      alturaInicio_m, alturaFin_m,
      franjaInferior_m: 0, franjaSuperior_m: 0,
      franjaInferiorEnAlturaOcupada: false,
      cubreDePisoAMinimo: true,
      rechazado: false, justificacion: null, aviso: null, referencias: REFERENCIAS,
    };
  }

  // Extensión incoherente: no se interpreta, se marca.
  if (alturaFin_m <= alturaInicio_m) {
    return {
      declarada: true,
      alturaInicio_m, alturaFin_m,
      franjaInferior_m: 0, franjaSuperior_m: 0,
      franjaInferiorEnAlturaOcupada: false,
      cubreDePisoAMinimo: false,
      rechazado: true, justificacion: null,
      aviso: `Extensión vertical incoherente en ${nombre}: el blindaje terminaría en ${cm(alturaFin_m)} m, por debajo de su arranque en ${cm(alturaInicio_m)} m. Revise la captura del plano.`,
      referencias: REFERENCIAS,
    };
  }

  const franjaInferior_m = Math.max(0, alturaInicio_m - ALTURA_ARRANQUE_NORMATIVA_M);
  const franjaSuperior_m = Math.max(0, ALTURA_BLINDAJE_MIN_M - alturaFin_m);
  const hayFranjaInferior = franjaInferior_m > TOLERANCIA_FRANJA_M;
  const hayFranjaSuperior = franjaSuperior_m > TOLERANCIA_FRANJA_M;
  const franjaInferiorEnAlturaOcupada = hayFranjaInferior && alturaInicio_m > ALTURA_ARRANQUE_NORMATIVA_M;
  const cubreDePisoAMinimo = !hayFranjaInferior && !hayFranjaSuperior;

  if (cubreDePisoAMinimo) {
    return {
      declarada: true,
      alturaInicio_m, alturaFin_m,
      franjaInferior_m: 0, franjaSuperior_m: 0,
      franjaInferiorEnAlturaOcupada: false,
      cubreDePisoAMinimo: true,
      rechazado: false, justificacion: null, aviso: null, referencias: REFERENCIAS,
    };
  }

  const partes: string[] = [];
  if (hayFranjaInferior) partes.push(`franja sin blindaje de ${cm(ALTURA_ARRANQUE_NORMATIVA_M)} a ${cm(alturaInicio_m)} m`);
  if (hayFranjaSuperior) partes.push(`franja sin blindaje de ${cm(alturaFin_m)} a ${cm(ALTURA_BLINDAJE_MIN_M)} m`);
  const descripcion = partes.join(' y ');
  const dentroDeOcupada = franjaInferiorEnAlturaOcupada
    ? ` La franja inferior cae ENTERA dentro de la altura ocupada (0–${ALTURA_OCUPACION_MAX_M} m): es la altura del tronco de una persona acostada o sentada al otro lado del muro, y por esa franja la línea directa fuente → ocupación vecina no atraviesa blindaje alguno.`
    : '';

  const motivo = (b.franjaSinBlindajeJustificacion ?? '').trim();
  if (motivo.length < JUSTIFICACION_MINIMA_CARACTERES) {
    return {
      declarada: true,
      alturaInicio_m, alturaFin_m,
      franjaInferior_m, franjaSuperior_m,
      franjaInferiorEnAlturaOcupada,
      cubreDePisoAMinimo: false,
      rechazado: true, justificacion: null,
      aviso:
        `En ${nombre} hay ${descripcion} SIN justificación geométrica escrita.` + dentroDeOcupada +
        ` La práctica normativa es blindar del piso a ${ALTURA_BLINDAJE_MIN_M} m (NCRP 147 §4.3), con traslape en losa y piso. ` +
        'Documente el cálculo del ángulo fuente → franja → ocupación vecina a todas las alturas ocupadas (0 a ' +
        `${ALTURA_OCUPACION_MAX_M} m), o blinde desde el piso. El espesor del muro NO cubre la franja: por ahí no hay muro.`,
      referencias: REFERENCIAS,
    };
  }

  return {
    declarada: true,
    alturaInicio_m, alturaFin_m,
    franjaInferior_m, franjaSuperior_m,
    franjaInferiorEnAlturaOcupada,
    cubreDePisoAMinimo: false,
    rechazado: false, justificacion: motivo,
    aviso:
      `En ${nombre} hay ${descripcion}, aplicada con la justificación geométrica documentada: «${motivo}».` +
      dentroDeOcupada + ` Criterio de referencia: piso a ${ALTURA_BLINDAJE_MIN_M} m (NCRP 147 §4.3).`,
    referencias: REFERENCIAS,
  };
}
