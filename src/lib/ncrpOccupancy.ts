/**
 * ═══════════════════════════════════════════════════════════
 * NCRP 147 / NCRP 151 — Occupancy Factors (T)
 * Standard occupancy factors for shielding design
 * ═══════════════════════════════════════════════════════════
 */

import { P_CONTROLADA_mSv_semana, P_NO_CONTROLADA_mSv_semana } from './limitesDosis';

export interface OccupancyProfile {
  id: string;
  name: string;
  nameEs: string;
  occupancyFactor: number; // T factor
  description: string;
  descriptionEs: string;
  typicalUse: string[];
  ncrpReference: string; // Section reference
  /**
   * PR-07 (auditoría de protección radiológica, 31-12-2026). T de la Tabla 4.1 de NCRP 147 para
   * este tipo de área. Es un PISO: un T menor sólo se aplica con justificación escrita
   * (`factorOcupacionEfectivo`), nunca por omisión. Sin este campo el piso es el propio
   * `occupancyFactor`.
   */
  occupancyFactorNCRP147?: number;
  /** T mínimo admisible con justificación documentada (NCRP 147 Tabla 4.1, un escalón abajo). */
  occupancyFactorMinimoJustificado?: number;
}

/** NCRP 147 Table A.1 — Occupancy Factors */
export const NCRP_OCCUPANCY_PROFILES: OccupancyProfile[] = [
  {
    id: 'control_room',
    name: 'Control Room / Treatment Room',
    nameEs: 'Sala de Control / Sala de Tratamiento',
    occupancyFactor: 1.0,
    description: 'Fully occupied areas — staff working full time',
    descriptionEs: 'Areas totalmente ocupadas — personal trabajando tiempo completo',
    typicalUse: ['LINAC control room', 'CT control room', 'Fluoro control room'],
    ncrpReference: 'NCRP 147 Table A.1, T=1'
  },
  {
    id: 'office',
    name: 'Administrative Office / Consultation',
    nameEs: 'Oficina Administrativa / Consultorio',
    occupancyFactor: 1.0,
    description: 'Administrative areas — staff working full time',
    descriptionEs: 'Areas administrativas — personal trabajando tiempo completo',
    typicalUse: ['Physicist office', 'Physician office', 'Secretariat'],
    ncrpReference: 'NCRP 147 Table A.1, T=1'
  },
  {
    id: 'patient_room',
    name: 'Patient Room / Ward',
    nameEs: 'Cuarto de Paciente / Sala de Hospital',
    occupancyFactor: 1.0,
    description: 'Inpatient areas — occupied by patients full time',
    descriptionEs: 'Areas de internamiento — ocupadas por pacientes tiempo completo',
    typicalUse: ['Inpatient ward', 'Recovery room', 'ICU'],
    ncrpReference: 'NCRP 147 Table A.1, T=1'
  },
  {
    id: 'corridor',
    name: 'Corridor / Hallway',
    nameEs: 'Corredor / Pasillo',
    occupancyFactor: 0.2,
    description: 'Partially occupied — traffic areas',
    descriptionEs: 'Parcialmente ocupado — areas de transito',
    typicalUse: ['Staff corridor', 'Patient corridor', 'Service hallway'],
    ncrpReference: 'NCRP 147 Table A.1, T=1/5'
  },
  {
    id: 'elevator',
    name: 'Elevator / Stairs',
    nameEs: 'Elevador / Escaleras',
    occupancyFactor: 0.05,
    description: 'Occasional use — vertical circulation',
    descriptionEs: 'Uso ocasional — circulacion vertical',
    typicalUse: ['Elevator shaft', 'Stairwell', 'Escalator'],
    ncrpReference: 'NCRP 147 Table A.1, T=1/20'
  },
  {
    id: 'waiting_room',
    name: 'Waiting Room / Lounge',
    nameEs: 'Sala de Espera / Vestibulo',
    occupancyFactor: 0.05,
    description: 'Occasional use — public waiting areas',
    descriptionEs: 'Uso ocasional — areas de espera publica',
    typicalUse: ['Patient waiting', 'Family lounge', 'Reception area'],
    ncrpReference: 'NCRP 147 Table A.1, T=1/20'
  },
  {
    id: 'restroom',
    name: 'Restroom / Locker Room',
    nameEs: 'Bano / Vestidor',
    occupancyFactor: 0.05,
    description: 'Occasional use — brief occupancy',
    descriptionEs: 'Uso ocasional — occupacion breve',
    typicalUse: ['Public restroom', 'Staff locker room', 'Changing room'],
    ncrpReference: 'NCRP 147 Table A.1, T=1/20'
  },
  {
    id: 'parking',
    name: 'Parking Lot / Unattended Outdoor',
    nameEs: 'Estacionamiento / Exterior No Atendido',
    occupancyFactor: 0.025,
    description: 'Rarely occupied — outdoor areas',
    descriptionEs: 'Raramente ocupado — areas exteriores',
    typicalUse: ['Parking', 'Roof access', 'Mechanical yard'],
    ncrpReference: 'NCRP 147 Table A.1, T=1/40'
  },
  {
    // PR-07 (31-12-2026): traía T = 1/20, el valor que la Tabla 4.1 reserva a baños públicos,
    // almacenes y exteriores con asientos. Un local comercial vecino lo ocupa su personal toda la
    // jornada: en la Tabla 4.1 es «occupied space in nearby buildings» / área administrativa,
    // T = 1. Los dos muros críticos del proyecto colindan con negocios ocupados y el error
    // valía 1.3 décadas de espesor (log10(20)).
    id: 'store',
    name: 'Retail Store / Commercial (occupied neighbouring premises)',
    nameEs: 'Tienda / Comercial (local vecino ocupado)',
    occupancyFactor: 1.0,
    occupancyFactorNCRP147: 1.0,
    occupancyFactorMinimoJustificado: 0.2,
    description: 'Commercial areas occupied by their staff during the whole working day',
    descriptionEs: 'Areas comerciales ocupadas por su personal durante toda la jornada',
    typicalUse: ['Gift shop', 'Cafeteria', 'Pharmacy', 'Adjacent occupied business', 'Occupied space in nearby buildings'],
    ncrpReference: 'NCRP 147 Table 4.1, T=1 (occupied space in nearby buildings); T=1/5 only with documented justification'
  },
  {
    // PR-07 (31-12-2026): traía T = 1/20 y mezclaba «Playground» con la banqueta. La Tabla 4.1
    // separa las dos cosas: un área de juego infantil es área plenamente ocupada (T = 1) y nunca
    // puede heredar el T de un paso peatonal. El perfil queda en T = 1 y sólo baja a 1/5 con
    // justificación escrita del tránsito real (`factorOcupacionEfectivo`).
    id: 'public_street',
    name: 'Public Street / Sidewalk',
    nameEs: 'Calle Publica / Banqueta',
    occupancyFactor: 1.0,
    occupancyFactorNCRP147: 1.0,
    occupancyFactorMinimoJustificado: 0.2,
    description: 'Public thoroughfare next to the facility — occupancy must be justified, not assumed',
    descriptionEs: 'Via publica contigua a la instalacion — la ocupacion se justifica, no se supone',
    typicalUse: ['Sidewalk', 'Public road'],
    ncrpReference: 'NCRP 147 Table 4.1, T=1; T=1/5 only with documented justification of actual transit'
  },
  {
    // PR-07 (31-12-2026): perfil propio para áreas de juego infantil, que la Tabla 4.1 enumera
    // entre las áreas plenamente ocupadas («children\'s indoor play areas», T = 1). Antes
    // «Playground» viajaba dentro del perfil de banqueta con T = 1/20.
    id: 'playground',
    name: 'Playground / Children Play Area',
    nameEs: 'Area de Juego Infantil',
    occupancyFactor: 1.0,
    occupancyFactorNCRP147: 1.0,
    occupancyFactorMinimoJustificado: 0.2,
    description: 'Children play areas — fully occupied area; children are the most sensitive group',
    descriptionEs: 'Areas de juego infantil — area plenamente ocupada; los ninos son el grupo mas sensible',
    typicalUse: ['Playground', 'Children indoor play area', 'School yard', 'Kindergarten'],
    ncrpReference: "NCRP 147 Table 4.1, T=1 (children's indoor play areas)"
  },
  {
    id: 'darkroom',
    name: 'Darkroom / Film Storage',
    nameEs: 'Cuarto Oscuro / Almacen de Pelicula',
    occupancyFactor: 0.025,
    description: 'Rarely occupied — film storage areas',
    descriptionEs: 'Raramente ocupado — areas de almacenamiento de pelicula',
    typicalUse: ['Film storage', 'Archive room', 'Server room'],
    ncrpReference: 'NCRP 147 Table A.1, T=1/40'
  },
  {
    id: 'attic',
    name: 'Attic / Crawl Space / Unoccupied',
    nameEs: 'Atico / Espacio de Acceso / No Ocupado',
    occupancyFactor: 0.0,
    description: 'Unoccupied — storage only, no person access',
    descriptionEs: 'No ocupado — solo almacenamiento, sin acceso de personas',
    typicalUse: ['Attic', 'Crawl space', 'Mechanical penthouse'],
    ncrpReference: 'NCRP 147 Table A.1, T=0 (uncontrolled)'
  }
];

/** Design goals (P) in mSv/week per NCRP 147 / 151. Derivados de la fuente única `limitesDosis.ts`. */
export const NCRP_DESIGN_GOALS = {
  /** Controlled areas (P_CONTROLADA_mSv_semana) */
  controlled: P_CONTROLADA_mSv_semana,
  /** Uncontrolled areas (P_NO_CONTROLADA_mSv_semana) */
  uncontrolled: P_NO_CONTROLADA_mSv_semana,
  /** Public areas: objetivo de área no controlada */
  public: P_NO_CONTROLADA_mSv_semana,
  /** Staff areas: objetivo de área controlada */
  staff: P_CONTROLADA_mSv_semana,
  /** Shielded console area: objetivo de área no controlada (criterio conservador de la herramienta) */
  console: P_NO_CONTROLADA_mSv_semana,
} as const;

/** Perfil por `id`; lanza si el id no existe (el catálogo es fuente única). */
export function perfilOcupacion(id: string): OccupancyProfile {
  const perfil = NCRP_OCCUPANCY_PROFILES.find((p) => p.id === id);
  if (!perfil) throw new Error(`Perfil de ocupación desconocido: ${id}`);
  return perfil;
}

/** Suggest occupancy profile based on region/barrier name keywords */
export function suggestOccupancyProfile(name: string): OccupancyProfile {
  const lower = name.toLowerCase();
  if (lower.includes('control')) return perfilOcupacion('control_room');
  if (lower.includes('oficina') || lower.includes('office')) return perfilOcupacion('office');
  if (lower.includes('paciente') || lower.includes('patient')) return perfilOcupacion('patient_room');
  if (lower.includes('pasillo') || lower.includes('corridor') || lower.includes('hall')) return perfilOcupacion('corridor');
  if (lower.includes('elevador') || lower.includes('elevator') || lower.includes('escalera')) return perfilOcupacion('elevator');
  if (lower.includes('espera') || lower.includes('waiting') || lower.includes('lobby')) return perfilOcupacion('waiting_room');
  if (lower.includes('bano') || lower.includes('restroom') || lower.includes('locker')) return perfilOcupacion('restroom');
  if (lower.includes('estacionamiento') || lower.includes('parking')) return perfilOcupacion('parking');
  // PR-07: áreas de juego infantil ANTES que tienda y calle; la Tabla 4.1 las pone en T = 1.
  if (lower.includes('juego') || lower.includes('playground') || lower.includes('ludoteca') || lower.includes('kinder') || lower.includes('guarderia') || lower.includes('guardería')) return perfilOcupacion('playground');
  // PR-07: un negocio vecino ocupado es «occupied space in nearby buildings» (T = 1).
  if (lower.includes('tienda') || lower.includes('store') || lower.includes('cafeteria') || lower.includes('negocio') || lower.includes('comercio') || lower.includes('comercial') || lower.includes('local') || lower.includes('spa')) return perfilOcupacion('store');
  if (lower.includes('calle') || lower.includes('street') || lower.includes('banqueta') || lower.includes('exterior')) return perfilOcupacion('public_street');
  // Default: corridor for unknown
  return perfilOcupacion('corridor');
}

/**
 * PR-07 — T efectivo con justificación OBLIGATORIA por debajo del valor de la Tabla 4.1.
 *
 * NCRP 147 Tabla 4.1 da el T que corresponde a cada tipo de área. Rebajarlo reduce el espesor
 * requerido (B = P/(K·T), de modo que pasar de T = 1 a T = 1/20 ahorra log10(20) = 1.3 décadas),
 * así que la rebaja no puede aplicarse por omisión: exige una justificación escrita, y nunca
 * por debajo de `occupancyFactorMinimoJustificado`. Sin justificación suficiente se devuelve el
 * valor de la Tabla 4.1 (conservador) y un aviso de auditoría.
 */
export const JUSTIFICACION_MINIMA_CARACTERES = 20;

export interface FactorOcupacionEfectivo {
  /** T que debe usar el motor. */
  T: number;
  /** T que pidió el proyecto (sin corregir). */
  TSolicitado: number;
  /** T de la Tabla 4.1 para el tipo de área. */
  TNCRP147: number;
  /** `true` si se descartó el T pedido por falta de justificación o por quedar bajo el mínimo. */
  rechazado: boolean;
  /** Aviso de auditoría en español, o `null` si el T pedido se aceptó tal cual. */
  aviso: string | null;
}

export function factorOcupacionEfectivo(
  perfil: Pick<OccupancyProfile, 'id' | 'nameEs' | 'occupancyFactor' | 'occupancyFactorNCRP147' | 'occupancyFactorMinimoJustificado'>,
  TSolicitado: number,
  justificacion?: string | null,
): FactorOcupacionEfectivo {
  const TNCRP147 = perfil.occupancyFactorNCRP147 ?? perfil.occupancyFactor;
  const minimo = perfil.occupancyFactorMinimoJustificado ?? TNCRP147;
  const valido = Number.isFinite(TSolicitado) && TSolicitado > 0 && TSolicitado <= 1;
  if (!valido) {
    return {
      T: TNCRP147,
      TSolicitado,
      TNCRP147,
      rechazado: true,
      aviso: `Factor de ocupación fuera de (0, 1] en «${perfil.nameEs}»: se usa T = ${TNCRP147} de NCRP 147 Tabla 4.1.`,
    };
  }
  if (TSolicitado >= TNCRP147) {
    return { T: TSolicitado, TSolicitado, TNCRP147, rechazado: false, aviso: null };
  }
  const motivo = (justificacion ?? '').trim();
  if (motivo.length < JUSTIFICACION_MINIMA_CARACTERES) {
    return {
      T: TNCRP147,
      TSolicitado,
      TNCRP147,
      rechazado: true,
      aviso: `T = ${TSolicitado} en «${perfil.nameEs}» queda por debajo del T = ${TNCRP147} de NCRP 147 Tabla 4.1 y NO trae justificación escrita: se calcula con T = ${TNCRP147}. Documente la ocupación real (rotación de personas, horario) para poder bajarlo.`,
    };
  }
  if (TSolicitado < minimo) {
    return {
      T: minimo,
      TSolicitado,
      TNCRP147,
      rechazado: true,
      aviso: `T = ${TSolicitado} en «${perfil.nameEs}» queda por debajo del mínimo justificable de NCRP 147 Tabla 4.1 (T = ${minimo}): se calcula con T = ${minimo} aunque haya justificación.`,
    };
  }
  return {
    T: TSolicitado,
    TSolicitado,
    TNCRP147,
    rechazado: false,
    aviso: `T = ${TSolicitado} en «${perfil.nameEs}», por debajo del T = ${TNCRP147} de NCRP 147 Tabla 4.1, se aplica con la justificación documentada: «${motivo}».`,
  };
}

/** Get design goal (P) based on area type */
export function getDesignGoal(areaType: 'controlled' | 'uncontrolled' | 'public' | 'staff' | 'console'): number {
  return NCRP_DESIGN_GOALS[areaType];
}

/** Format occupancy factor for display */
export function formatOccupancy(factor: number): string {
  if (factor === 1) return '1 (total)';
  if (factor === 0.5) return '1/2 (media jornada)';
  if (factor === 0.2) return '1/5 (parcial)';
  if (factor === 0.125) return '1/8 (puerta de pasillo)';
  if (factor === 0.05) return '1/20 (ocasional)';
  if (factor === 0.025) return '1/40 (raro)';
  if (factor === 0) return '0 (no ocupado)';
  return factor.toString();
}
