/**
 * PR-06 (auditoría de protección radiológica, 31-12-2026) — ninguna cifra de obra de un búnker de
 * teleterapia sale sin declarar la energía.
 *
 * El hallazgo: el renglón más caro de un proyecto de búnker de acelerador lineal se cotizó como
 * área × espesor × precio del material, sin declarar en ningún lado la energía nominal del linac,
 * las juntas de mortero, el traslape de las piezas, el control de densidad pieza a pieza, ni si
 * están evaluados el laberinto, la puerta y los neutrones. `calculateBarrierCost` permitía
 * exactamente eso: cuatro números y una cifra en pesos.
 *
 * Por qué importa (NCRP 151 §5 y §6):
 *
 * - La ENERGÍA fija el TVL de la barrera primaria (Tabla B.2) y decide si hacen falta neutrones,
 *   gammas de captura, laberinto y puerta. Este repositorio pone ese umbral en 10 MV INCLUSIVE
 *   (`ENERGIA_NEUTRONES_MIN_MV` en `shieldingMath.ts`, decisión del propietario del 23-11-2026,
 *   porque la Tabla B.9 tabula equipos de 10 MV). Sin energía declarada no se sabe siquiera si la
 *   cotización cubre el alcance correcto.
 * - NCRP 151 §5 supone barrera primaria de CONCRETO COLADO. Con mampostería hay que justificar la
 *   fuga por las JUNTAS DE MORTERO, el TRASLAPE entre hiladas y la densidad verificada pieza a
 *   pieza: una junta a hueso o sin traslape es un camino de fuga que el cálculo de espesor no ve.
 * - Con ≥ 10 MV, LABERINTO, PUERTA y NEUTRONES son renglones de obra por derecho propio (el
 *   repositorio ya los calcula en `laberintoPuerta.ts` / `ncrp151Laberinto.ts`). Una cifra que sólo
 *   cubre los muros y se presenta como el costo del búnker está incompleta por construcción.
 *
 * Qué hace este módulo: NO rediseña el búnker ni toca un TVL, una densidad o un precio. Sólo
 * impide que el sistema entregue una cifra de obra de teleterapia sin esas declaraciones:
 *
 * - `ContextoObra` obliga, en el tipo, a declarar si la barrera es de teleterapia y, si lo es, a
 *   acompañar la `DeclaracionBunkerTeleterapia`. No hay forma de llamar a `calculateBarrierCost`
 *   para un búnker de linac sin pasar por ahí.
 * - Falta la energía (o es absurda) → la cifra se BLOQUEA: no se devuelve número.
 * - Faltan juntas, traslape o control de densidad → la cifra se BLOQUEA (son los supuestos del §5
 *   que el espesor no cubre).
 * - Laberinto, puerta o neutrones sin evaluar a ≥ 10 MV → la cifra sale marcada como INCOMPLETA,
 *   con la lista de lo que no cubre, para que nadie la lea como el costo del búnker.
 *
 * Referencias: NCRP 151 §5 (barreras primarias y secundarias), §6 y §2.4 (neutrones, laberinto y
 * puerta), Tablas B.2 y B.9.
 */
import { ENERGIA_NEUTRONES_MIN_MV } from '@/lib/shieldingMath';

/** Cómo se resuelve la junta entre piezas, o si la barrera es de concreto colado (el supuesto de NCRP 151 §5). */
export type ResolucionJunta = 'concreto_colado' | 'junta_traslapada' | 'junta_a_hueso' | 'sin_declarar';

/** Energía nominal mínima y máxima admisibles en la declaración (MV). Fuera de ahí no es un linac clínico. */
export const ENERGIA_LINAC_MIN_MV = 4;
export const ENERGIA_LINAC_MAX_MV = 25;

export interface DeclaracionBunkerTeleterapia {
  /** Energía nominal de fotones del acelerador (MV). OBLIGATORIA: sin ella no hay cifra. */
  energia_MV?: number | null;
  /** Cómo se resuelve la junta. `sin_declarar` bloquea la cifra (NCRP 151 §5 supone concreto colado). */
  resolucionJunta?: ResolucionJunta;
  /** Traslape declarado entre hiladas (mm). Con junta traslapada debe ser > 0. */
  traslape_mm?: number | null;
  /** ¿Hay control de densidad pieza a pieza? Con mampostería es obligatorio declararlo. */
  controlDensidadPorPieza?: boolean | null;
  /** ¿Está evaluado el laberinto (NCRP 151 §2.4)? */
  laberintoEvaluado?: boolean | null;
  /** ¿Está evaluada la puerta (NCRP 151 §2.4.3, §7.1.13)? */
  puertaEvaluada?: boolean | null;
  /** ¿Hay memoria de neutrones y gammas de captura (NCRP 151 §6)? */
  memoriaNeutrones?: boolean | null;
}

/** Contexto obligatorio de toda cifra de obra. El tipo es lo que impide saltarse la declaración. */
export type ContextoObra =
  | { modalidad: 'no_teleterapia' }
  | { modalidad: 'teleterapia'; declaracion: DeclaracionBunkerTeleterapia };

export interface RevisionDeclaracion {
  /** `true` sólo si no hay bloqueantes: la cifra puede emitirse (completa o marcada incompleta). */
  entregable: boolean;
  /** Lo que impide emitir la cifra. */
  bloqueantes: string[];
  /** Alcance que la cifra NO cubre; no impide emitirla, pero la marca como incompleta. */
  noCubre: string[];
  /** Energía declarada (MV), o `null`. */
  energia_MV: number | null;
  /** `true` si la energía declarada exige neutrones, laberinto y puerta (≥ 10 MV inclusive). */
  exigeNeutrones: boolean;
  referencias: string[];
}

/**
 * Revisa la declaración de un búnker de teleterapia. No calcula blindaje: sólo dice si la
 * declaración alcanza para emitir una cifra de obra y qué alcance queda fuera.
 */
export function revisarDeclaracionBunker(d: DeclaracionBunkerTeleterapia): RevisionDeclaracion {
  const bloqueantes: string[] = [];
  const noCubre: string[] = [];

  const e = d.energia_MV;
  const energiaValida = typeof e === 'number' && Number.isFinite(e) && e >= ENERGIA_LINAC_MIN_MV && e <= ENERGIA_LINAC_MAX_MV;
  if (!energiaValida) {
    bloqueantes.push(
      e === null || e === undefined
        ? 'Energía nominal del acelerador SIN DECLARAR: NCRP 151 §5 fija el TVL de la barrera primaria por energía (Tabla B.2) ' +
          `y desde ${ENERGIA_NEUTRONES_MIN_MV} MV inclusive exige neutrones, captura, laberinto y puerta. Sin energía no hay cifra de obra.`
        : `Energía nominal declarada fuera de (${ENERGIA_LINAC_MIN_MV}–${ENERGIA_LINAC_MAX_MV} MV): «${String(e)}». Declare la energía real del equipo.`,
    );
  }
  const energia_MV = energiaValida ? (e as number) : null;
  const exigeNeutrones = energia_MV !== null && energia_MV >= ENERGIA_NEUTRONES_MIN_MV;

  const junta = d.resolucionJunta ?? 'sin_declarar';
  if (junta === 'sin_declarar') {
    bloqueantes.push(
      'Juntas SIN DECLARAR: NCRP 151 §5 supone barrera primaria de concreto colado. Con mampostería hay que declarar ' +
      'cómo se resuelve la junta de mortero, que el cálculo de espesor no ve y es camino de fuga.',
    );
  }
  if (junta === 'junta_a_hueso') {
    bloqueantes.push(
      'Junta a hueso declarada en barrera de teleterapia: sin mortero ni traslape la junta es un camino de fuga directo. ' +
      'Resuelva la junta (traslape) o use concreto colado antes de cotizar.',
    );
  }
  if (junta === 'junta_traslapada' && !(typeof d.traslape_mm === 'number' && d.traslape_mm > 0)) {
    bloqueantes.push('Junta traslapada declarada SIN traslape (mm): declare el traslape efectivo entre hiladas.');
  }
  if (junta !== 'concreto_colado' && d.controlDensidadPorPieza !== true) {
    bloqueantes.push(
      'Control de densidad pieza a pieza SIN DECLARAR o no previsto: con mampostería la densidad de diseño debe ' +
      'verificarse pieza a pieza (la densidad nominal del fabricante no basta).',
    );
  }

  if (exigeNeutrones) {
    if (d.memoriaNeutrones !== true) noCubre.push(`Memoria de neutrones y gammas de captura (NCRP 151 §6; ≥ ${ENERGIA_NEUTRONES_MIN_MV} MV)`);
    if (d.laberintoEvaluado !== true) noCubre.push('Laberinto (NCRP 151 §2.4)');
    if (d.puertaEvaluada !== true) noCubre.push('Puerta blindada (NCRP 151 §2.4.3 y §7.1.13)');
  }

  return {
    entregable: bloqueantes.length === 0,
    bloqueantes,
    noCubre,
    energia_MV,
    exigeNeutrones,
    referencias: ['NCRP 151 §5', 'NCRP 151 §6', 'NCRP 151 §2.4', 'NCRP 151 Tabla B.2', 'NCRP 151 Tabla B.9'],
  };
}

/** Cifra de obra bloqueada: no hay número, sólo el motivo. */
export interface CifraBloqueada {
  entregada: false;
  motivo: string;
  bloqueantes: string[];
  referencias: string[];
}

/** Cifra de obra emitida; `completa: false` cuando hay alcance declarado como no cubierto. */
export interface CifraEmitida {
  entregada: true;
  total_cost: number;
  cost_per_m2: number;
  currency: string;
  completa: boolean;
  noCubre: string[];
  /** Leyenda que debe acompañar a la cifra en cualquier reporte cuando `completa` es `false`. */
  leyenda: string | null;
}

export type CifraDeObra = CifraBloqueada | CifraEmitida;

/**
 * Convierte un costo ya calculado en una cifra de obra entregable, o la bloquea. Es el único punto
 * por el que una cifra de teleterapia puede salir del sistema.
 */
export function cifraDeObra(
  costo: { total_cost: number; cost_per_m2: number; currency: string } | null,
  contexto: ContextoObra,
): CifraDeObra {
  if (contexto.modalidad === 'no_teleterapia') {
    if (!costo) {
      return { entregada: false, motivo: 'No hay costo calculable: región o material desconocidos.', bloqueantes: [], referencias: [] };
    }
    return { entregada: true, ...costo, completa: true, noCubre: [], leyenda: null };
  }

  const revision = revisarDeclaracionBunker(contexto.declaracion);
  if (!revision.entregable) {
    return {
      entregada: false,
      motivo:
        'Cifra de obra BLOQUEADA para búnker de teleterapia: faltan declaraciones que NCRP 151 §5-6 exige antes de ' +
        'poder cotizar. No se entrega número.',
      bloqueantes: revision.bloqueantes,
      referencias: revision.referencias,
    };
  }
  if (!costo) {
    return { entregada: false, motivo: 'No hay costo calculable: región o material desconocidos.', bloqueantes: [], referencias: revision.referencias };
  }
  const completa = revision.noCubre.length === 0;
  return {
    entregada: true,
    ...costo,
    completa,
    noCubre: revision.noCubre,
    leyenda: completa
      ? null
      : `CIFRA INCOMPLETA (${revision.energia_MV} MV): no cubre ${revision.noCubre.join('; ')}. ` +
        'No puede presentarse como el costo del búnker.',
  };
}
