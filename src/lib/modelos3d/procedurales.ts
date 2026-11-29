/**
 * Modelos 3D GENÉRICOS hechos en código (procedurales) para el cuarto de I-131 y el búnker en modo «Real»
 * (bandera VITE_ELECTRONICA_TID_3D). Son propios de RadShield-MX: no copian ningún modelo de terceros, no llevan marca
 * ni logotipo y no tienen licencia ajena, así que pueden vivir en este repositorio público. Están registrados en
 * `src/data/modelos3d/manifiesto.json` (docs/MODELOS-3D-LIBRES.md).
 *
 * Este módulo es sólo datos (sin Babylon): cada modelo es una lista de piezas simples (caja, cilindro, esfera,
 * semiesfera, toro) con tamaño real en metros. `construirProcedural.ts` las convierte en mallas de Babylon.
 *
 * Marco local: +X a lo ancho (o a lo largo en la cama y la camilla), +Y arriba, +Z hacia el frente (la pantalla o la
 * cara útil mira a +Z). Rotación de cada pieza en radianes con la convención de Babylon (yaw Y, pitch X, roll Z).
 * Anclaje:
 *   · 'piso'   → el origen está en el piso, en el centro de la huella; la pieza más baja toca y = 0.
 *   · 'centro' → el origen es el centro del equipo (como las primitivas de la escena RF, colocadas a su altura z_m).
 *               Con `alturaCentro_m` se agrega el soporte hasta el piso (atril, pedestal rodable).
 */

export type FormaPieza = 'caja' | 'cilindro' | 'esfera' | 'semiesfera' | 'toro';

/** Papel de color de la pieza; `acento` toma el color del semáforo de dosis del equipo. */
export type RolColor =
  | 'estructura' | 'metal' | 'blanco' | 'oscuro' | 'pantalla' | 'colchon' | 'madera' | 'ceramica'
  | 'plastico' | 'acento' | 'plomo' | 'vidrio' | 'alarma' | 'hueco';

export interface Pieza {
  n: string;
  f: FormaPieza;
  /**
   * caja: [ancho X, alto Y, fondo Z]; cilindro: [diámetro arriba, alto, diámetro abajo] (eje Y);
   * esfera y semiesfera: [diámetro, -, -] (la semiesfera es la mitad superior); toro: [diámetro, grosor, -] (anillo en XZ).
   */
  d: [number, number, number];
  p: [number, number, number];
  r?: [number, number, number];
  c: RolColor;
}

export type TipoModeloProcedural =
  | 'gammacamara_spect' | 'cama_hospital' | 'buro' | 'silla' | 'mesa' | 'mesa_puente' | 'monitor_signos'
  | 'bomba_infusion' | 'oximetro' | 'pulsera' | 'camara_vigilancia' | 'tv' | 'router_ap' | 'gateway_ble'
  | 'detector_area' | 'contaminometro' | 'camara_ionizacion' | 'sanitario' | 'lavabo' | 'mampara_plomada';

export interface ModeloProcedural {
  tipo: TipoModeloProcedural;
  nombre: string;
  anclaje: 'piso' | 'centro';
  /** Caja envolvente esperada (ancho X, alto Y, fondo Z) en m, sin el soporte opcional. */
  dimensiones_m: [number, number, number];
  piezas: Pieza[];
}

export interface OpcionesModelo {
  /** Sólo anclaje 'centro': altura del centro sobre el piso; agrega el soporte (atril o pedestal) hasta y = −alturaCentro_m. */
  alturaCentro_m?: number;
}

const PI = Math.PI;
const caja = (n: string, d: [number, number, number], p: [number, number, number], c: RolColor, r?: [number, number, number]): Pieza => ({ n, f: 'caja', d, p, c, ...(r ? { r } : {}) });
const cil = (n: string, d: [number, number, number], p: [number, number, number], c: RolColor, r?: [number, number, number]): Pieza => ({ n, f: 'cilindro', d, p, c, ...(r ? { r } : {}) });
const esf = (n: string, diam: number, p: [number, number, number], c: RolColor): Pieza => ({ n, f: 'esfera', d: [diam, diam, diam], p, c });

function gammacamara(): Pieza[] {
  // SPECT de doble cabezal genérico: gantry de anillo con el eje a lo largo de Z, isocentro a 1.0 m, camilla hacia +Z.
  return [
    caja('base', [1.9, 0.25, 0.9], [0, 0.125, 0], 'estructura'),
    caja('pilar-izq', [0.25, 1.6, 0.7], [-0.95, 0.8, 0], 'estructura'),
    caja('pilar-der', [0.25, 1.6, 0.7], [0.95, 0.8, 0], 'estructura'),
    { n: 'anillo', f: 'toro', d: [1.5, 0.3, 0], p: [0, 1.0, 0], r: [PI / 2, 0, 0], c: 'estructura' },
    caja('cabezal-sup', [0.62, 0.2, 0.5], [0, 1.42, 0.05], 'plastico'),
    caja('cabezal-inf', [0.62, 0.2, 0.5], [0, 0.58, 0.05], 'plastico'),
    caja('cristal-sup', [0.56, 0.01, 0.42], [0, 1.315, 0.05], 'oscuro'),
    caja('cristal-inf', [0.56, 0.01, 0.42], [0, 0.685, 0.05], 'oscuro'),
    caja('pedestal-camilla', [0.4, 0.6, 0.6], [0, 0.3, 1.4], 'estructura'),
    caja('tablero-camilla', [0.48, 0.06, 2.0], [0, 0.88, 0.95], 'blanco'),
    caja('colchoneta', [0.46, 0.04, 1.9], [0, 0.93, 1.0], 'colchon'),
    caja('consola', [0.3, 0.22, 0.04], [0.7, 1.25, 0.37], 'pantalla'),
  ];
}

function cama(): Pieza[] {
  // Cama hospitalaria eléctrica genérica, a lo largo de X con la cabecera en −X; colchón arriba a 0.70 m.
  const ruedas = [-1, 1].flatMap((sx) => [-1, 1].map((sz) => cil(`rueda-${sx}${sz}`, [0.12, 0.04, 0.12], [sx * 0.85, 0.06, sz * 0.35], 'oscuro', [PI / 2, 0, 0])));
  return [
    ...ruedas,
    caja('chasis', [1.9, 0.12, 0.8], [0, 0.18, 0], 'metal'),
    caja('columna-cab', [0.1, 0.25, 0.1], [-0.6, 0.37, 0], 'metal'),
    caja('columna-pie', [0.1, 0.25, 0.1], [0.6, 0.37, 0], 'metal'),
    caja('plataforma', [2.0, 0.06, 0.9], [0, 0.53, 0], 'estructura'),
    caja('colchon', [1.95, 0.14, 0.88], [0.02, 0.63, 0], 'colchon'),
    caja('almohada', [0.35, 0.08, 0.6], [-0.75, 0.74, 0], 'blanco'),
    caja('cabecera', [0.05, 0.5, 0.95], [-1.06, 0.75, 0], 'estructura'),
    caja('piecera', [0.05, 0.35, 0.95], [1.06, 0.675, 0], 'estructura'),
    caja('barandal-cab-a', [0.9, 0.25, 0.03], [-0.45, 0.82, 0.46], 'plastico'),
    caja('barandal-cab-b', [0.9, 0.25, 0.03], [-0.45, 0.82, -0.46], 'plastico'),
    caja('barandal-pie-a', [0.7, 0.22, 0.03], [0.55, 0.8, 0.46], 'plastico'),
    caja('barandal-pie-b', [0.7, 0.22, 0.03], [0.55, 0.8, -0.46], 'plastico'),
  ];
}

function buro(): Pieza[] {
  return [
    ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => cil(`rueda-${sx}${sz}`, [0.04, 0.04, 0.04], [sx * 0.18, 0.02, sz * 0.16], 'oscuro'))),
    caja('cuerpo', [0.45, 0.72, 0.42], [0, 0.38, 0], 'madera'),
    caja('cubierta', [0.48, 0.03, 0.45], [0, 0.755, 0], 'blanco'),
    caja('cajon', [0.4, 0.15, 0.01], [0, 0.6, 0.215], 'blanco'),
    caja('puerta', [0.4, 0.36, 0.01], [0, 0.3, 0.215], 'blanco'),
    caja('jaladera', [0.12, 0.015, 0.015], [0, 0.6, 0.225], 'metal'),
  ];
}

function silla(): Pieza[] {
  return [
    ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => cil(`pata-${sx}${sz}`, [0.03, 0.41, 0.03], [sx * 0.21, 0.205, sz * 0.19], 'metal'))),
    caja('asiento', [0.48, 0.08, 0.46], [0, 0.45, 0], 'plastico'),
    caja('respaldo', [0.48, 0.45, 0.06], [0, 0.72, -0.22], 'plastico', [-0.1, 0, 0]),
    caja('brazo-izq', [0.05, 0.04, 0.42], [-0.265, 0.66, 0], 'metal'),
    caja('brazo-der', [0.05, 0.04, 0.42], [0.265, 0.66, 0], 'metal'),
    cil('soporte-izq', [0.025, 0.2, 0.025], [-0.265, 0.55, 0.15], 'metal'),
    cil('soporte-der', [0.025, 0.2, 0.025], [0.265, 0.55, 0.15], 'metal'),
  ];
}

function mesa(): Pieza[] {
  return [
    caja('cubierta', [0.9, 0.03, 0.6], [0, 0.735, 0], 'madera'),
    ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => caja(`pata-${sx}${sz}`, [0.04, 0.72, 0.04], [sx * 0.41, 0.36, sz * 0.26], 'metal'))),
  ];
}

function mesaPuente(): Pieza[] {
  // Mesa puente (de cama): base en un lado (−X), columna y cubierta en voladizo hacia +X.
  return [
    caja('base', [0.12, 0.05, 0.6], [-0.34, 0.035, 0], 'metal'),
    cil('rueda-a', [0.05, 0.03, 0.05], [-0.34, 0.025, 0.27], 'oscuro', [0, 0, PI / 2]),
    cil('rueda-b', [0.05, 0.03, 0.05], [-0.34, 0.025, -0.27], 'oscuro', [0, 0, PI / 2]),
    caja('columna', [0.06, 0.85, 0.06], [-0.34, 0.475, 0], 'metal'),
    caja('cubierta', [0.8, 0.03, 0.4], [0, 0.915, 0], 'madera'),
  ];
}

function sanitario(): Pieza[] {
  // Tanque hacia −Z (contra el muro).
  return [
    caja('base', [0.24, 0.05, 0.3], [0, 0.025, 0.05], 'ceramica'),
    cil('taza', [0.38, 0.33, 0.3], [0, 0.215, 0.08], 'ceramica'),
    { n: 'asiento', f: 'toro', d: [0.32, 0.05, 0], p: [0, 0.4, 0.08], c: 'blanco' },
    caja('tanque', [0.42, 0.38, 0.18], [0, 0.6, -0.2], 'ceramica'),
    caja('boton', [0.05, 0.01, 0.05], [0, 0.795, -0.2], 'metal'),
  ];
}

function lavabo(): Pieza[] {
  // De pedestal, contra el muro en −Z. Sin espejo (los espejos confunden el escaneo LiDAR).
  return [
    cil('pedestal', [0.16, 0.7, 0.2], [0, 0.35, -0.1], 'ceramica'),
    caja('tazon', [0.55, 0.15, 0.45], [0, 0.775, 0], 'ceramica'),
    caja('cuenca', [0.42, 0.02, 0.3], [0, 0.845, 0.03], 'hueco'),
    cil('llave', [0.03, 0.12, 0.03], [0, 0.91, -0.17], 'metal'),
    caja('cano', [0.025, 0.025, 0.1], [0, 0.955, -0.12], 'metal'),
  ];
}

function mampara(): Pieza[] {
  return [
    ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => cil(`rueda-${sx}${sz}`, [0.07, 0.03, 0.07], [sx * 0.33, 0.035, sz * 0.19], 'oscuro', [0, 0, PI / 2]))),
    caja('base', [0.75, 0.06, 0.45], [0, 0.1, 0], 'metal'),
    caja('panel', [0.75, 1.25, 0.06], [0, 0.95, 0], 'plomo'),
    caja('ventana', [0.4, 0.3, 0.065], [0, 1.35, 0], 'vidrio'),
  ];
}

// ── Equipos electrónicos (anclaje 'centro') ──

function monitor(o: OpcionesModelo): Pieza[] {
  const p: Pieza[] = [
    caja('carcasa', [0.32, 0.26, 0.12], [0, 0, 0], 'acento'),
    caja('pantalla', [0.27, 0.19, 0.005], [0, 0.015, 0.0625], 'pantalla'),
    caja('botonera', [0.27, 0.03, 0.005], [0, -0.1, 0.0625], 'oscuro'),
    caja('asa', [0.2, 0.025, 0.03], [0, 0.1425, 0], 'oscuro'),
  ];
  const h = o.alturaCentro_m ?? 0;
  if (h > 0.3) {
    p.push(cil('poste', [0.035, h - 0.13, 0.035], [0, -(h + 0.13) / 2, -0.02], 'metal'));
    p.push(cil('base-rodable', [0.55, 0.04, 0.55], [0, -h + 0.02, -0.02], 'oscuro'));
  }
  return p;
}

function bomba(o: OpcionesModelo): Pieza[] {
  const p: Pieza[] = [
    caja('carcasa', [0.2, 0.25, 0.15], [0, 0, 0], 'acento'),
    caja('pantalla', [0.12, 0.06, 0.005], [0, 0.07, 0.0775], 'pantalla'),
    caja('puerta', [0.16, 0.1, 0.005], [0, -0.04, 0.0775], 'oscuro'),
    caja('abrazadera', [0.05, 0.05, 0.06], [0, 0, -0.1], 'metal'),
  ];
  const h = o.alturaCentro_m ?? 0;
  if (h > 0.3) {
    // Atril de 1.95 m con su base de 5 patas (simplificada a disco).
    p.push(cil('atril', [0.025, 1.95, 0.025], [0, -h + 0.975, -0.13], 'metal'));
    p.push(cil('base-atril', [0.6, 0.04, 0.6], [0, -h + 0.02, -0.13], 'oscuro'));
    p.push({ n: 'gancho', f: 'toro', d: [0.08, 0.01, 0], p: [0, -h + 1.94, -0.13], c: 'metal' });
  }
  return p;
}

function oximetro(): Pieza[] {
  return [
    caja('mitad-sup', [0.06, 0.018, 0.05], [0, 0.011, 0], 'acento'),
    caja('mitad-inf', [0.06, 0.018, 0.05], [0, -0.011, 0], 'blanco'),
    caja('display', [0.03, 0.002, 0.02], [0, 0.021, 0], 'pantalla'),
  ];
}

function pulsera(): Pieza[] {
  return [
    { n: 'banda', f: 'toro', d: [0.065, 0.012, 0], p: [0, 0, 0], c: 'oscuro' },
    caja('modulo', [0.03, 0.014, 0.04], [0.033, 0, 0], 'acento'),
  ];
}

function camara(): Pieza[] {
  // Domo de techo: base contra el plafón (+Y), domo hacia abajo.
  return [
    cil('base', [0.14, 0.02, 0.14], [0, 0.05, 0], 'acento'),
    { n: 'domo', f: 'semiesfera', d: [0.12, 0.12, 0.12], p: [0, 0.04, 0], r: [PI, 0, 0], c: 'vidrio' },
    esf('lente', 0.035, [0, -0.0, 0.015], 'oscuro'),
  ];
}

function tv(): Pieza[] {
  return [
    caja('marco', [1.02, 0.62, 0.04], [0, 0, -0.01], 'acento'),
    caja('pantalla', [0.96, 0.56, 0.005], [0, 0, 0.0125], 'pantalla'),
    caja('soporte', [0.3, 0.2, 0.05], [0, 0, -0.055], 'metal'),
  ];
}

function routerAp(): Pieza[] {
  // Punto de acceso de techo (disco).
  return [
    cil('soporte', [0.08, 0.02, 0.08], [0, 0.0275, 0], 'metal'),
    cil('cuerpo', [0.22, 0.035, 0.22], [0, 0, 0], 'acento'),
    cil('tapa', [0.2, 0.01, 0.2], [0, -0.0225, 0], 'blanco'),
    esf('led', 0.012, [0, -0.03, 0.06], 'pantalla'),
  ];
}

function gatewayBle(): Pieza[] {
  return [
    caja('cuerpo', [0.16, 0.04, 0.16], [0, 0, 0], 'acento'),
    cil('antena', [0.012, 0.06, 0.012], [0.06, -0.05, 0.06], 'oscuro'),
    esf('led', 0.01, [0, -0.02, 0.07], 'pantalla'),
  ];
}

function detectorArea(): Pieza[] {
  // Monitor de área de radiación de pared, genérico: pantalla, luz de alarma y sonda lateral.
  return [
    caja('carcasa', [0.22, 0.28, 0.09], [0, 0, 0], 'acento'),
    caja('display', [0.14, 0.06, 0.005], [0, 0.07, 0.0475], 'pantalla'),
    caja('teclas', [0.14, 0.03, 0.005], [0, -0.03, 0.0475], 'oscuro'),
    cil('baliza', [0.05, 0.05, 0.05], [0, 0.165, 0], 'alarma'),
    cil('sonda', [0.04, 0.18, 0.04], [0.14, -0.05, 0], 'blanco'),
  ];
}

function contaminometro(): Pieza[] {
  // Contaminómetro de mano con sonda tipo «pancake», apoyado (anclaje piso: sobre la superficie donde esté).
  return [
    caja('cuerpo', [0.1, 0.07, 0.2], [0, 0.035, 0], 'acento'),
    caja('asa', [0.03, 0.05, 0.14], [0, 0.095, 0], 'oscuro'),
    caja('pantalla', [0.07, 0.002, 0.05], [0, 0.071, 0.06], 'pantalla'),
    cil('sonda-pancake', [0.07, 0.02, 0.07], [0.12, 0.01, 0.05], 'metal'),
    caja('mango-sonda', [0.025, 0.025, 0.1], [0.12, 0.0125, -0.03], 'oscuro'),
  ];
}

function camaraIonizacion(): Pieza[] {
  // Medidor de tasa de dosis con cámara de ionización (el instrumento del egreso, NOM-013 §5.3), genérico.
  return [
    caja('cuerpo', [0.1, 0.14, 0.2], [0, 0.07, 0], 'acento'),
    cil('camara', [0.09, 0.08, 0.09], [0, 0.07, 0.14], 'blanco', [PI / 2, 0, 0]),
    caja('asa', [0.03, 0.06, 0.16], [0, 0.17, 0], 'oscuro'),
    caja('pantalla', [0.07, 0.04, 0.002], [0, 0.1, -0.101], 'pantalla'),
  ];
}

interface Definicion { nombre: string; anclaje: 'piso' | 'centro'; dimensiones_m: [number, number, number]; piezas: (o: OpcionesModelo) => Pieza[] }

/** Catálogo. Las dimensiones son típicas de equipos y muebles hospitalarios genéricos (no de una marca). */
export const CATALOGO_PROCEDURAL: Readonly<Record<TipoModeloProcedural, Definicion>> = {
  gammacamara_spect: { nombre: 'Gammacámara SPECT de doble cabezal (genérica)', anclaje: 'piso', dimensiones_m: [2.15, 1.9, 2.4], piezas: gammacamara },
  cama_hospital: { nombre: 'Cama hospitalaria eléctrica', anclaje: 'piso', dimensiones_m: [2.17, 1.0, 0.95], piezas: cama },
  buro: { nombre: 'Buró', anclaje: 'piso', dimensiones_m: [0.48, 0.77, 0.45], piezas: buro },
  silla: { nombre: 'Silla de visita', anclaje: 'piso', dimensiones_m: [0.58, 0.95, 0.5], piezas: silla },
  mesa: { nombre: 'Mesa', anclaje: 'piso', dimensiones_m: [0.9, 0.75, 0.6], piezas: mesa },
  mesa_puente: { nombre: 'Mesa puente (de cama)', anclaje: 'piso', dimensiones_m: [0.8, 0.93, 0.6], piezas: mesaPuente },
  monitor_signos: { nombre: 'Monitor de signos vitales', anclaje: 'centro', dimensiones_m: [0.32, 0.285, 0.125], piezas: monitor },
  bomba_infusion: { nombre: 'Bomba de infusión', anclaje: 'centro', dimensiones_m: [0.2, 0.25, 0.21], piezas: bomba },
  oximetro: { nombre: 'Oxímetro de pulso', anclaje: 'centro', dimensiones_m: [0.06, 0.042, 0.05], piezas: oximetro },
  pulsera: { nombre: 'Pulsera de telemetría', anclaje: 'centro', dimensiones_m: [0.086, 0.014, 0.077], piezas: pulsera },
  camara_vigilancia: { nombre: 'Cámara de vigilancia (domo)', anclaje: 'centro', dimensiones_m: [0.14, 0.08, 0.14], piezas: camara },
  tv: { nombre: 'Televisión de pared', anclaje: 'centro', dimensiones_m: [1.02, 0.62, 0.095], piezas: tv },
  router_ap: { nombre: 'Punto de acceso Wi-Fi de techo', anclaje: 'centro', dimensiones_m: [0.22, 0.073, 0.22], piezas: routerAp },
  gateway_ble: { nombre: 'Gateway BLE', anclaje: 'centro', dimensiones_m: [0.16, 0.1, 0.16], piezas: gatewayBle },
  detector_area: { nombre: 'Monitor de área de radiación (pared)', anclaje: 'centro', dimensiones_m: [0.27, 0.33, 0.095], piezas: detectorArea },
  contaminometro: { nombre: 'Contaminómetro con sonda pancake', anclaje: 'piso', dimensiones_m: [0.21, 0.12, 0.2], piezas: contaminometro },
  camara_ionizacion: { nombre: 'Medidor de tasa de dosis (cámara de ionización)', anclaje: 'piso', dimensiones_m: [0.1, 0.2, 0.28], piezas: camaraIonizacion },
  sanitario: { nombre: 'Sanitario', anclaje: 'piso', dimensiones_m: [0.42, 0.8, 0.56], piezas: sanitario },
  lavabo: { nombre: 'Lavabo de pedestal', anclaje: 'piso', dimensiones_m: [0.55, 0.97, 0.45], piezas: lavabo },
  mampara_plomada: { nombre: 'Mampara plomada rodable', anclaje: 'piso', dimensiones_m: [0.75, 1.58, 0.45], piezas: mampara },
};

export const TIPOS_PROCEDURALES = Object.keys(CATALOGO_PROCEDURAL) as TipoModeloProcedural[];

export function modeloProcedural(tipo: TipoModeloProcedural, o: OpcionesModelo = {}): ModeloProcedural {
  const d = CATALOGO_PROCEDURAL[tipo];
  return { tipo, nombre: d.nombre, anclaje: d.anclaje, dimensiones_m: d.dimensiones_m, piezas: d.piezas(o) };
}

/** Forma de equipo de la escena RF (electronicaTID) → modelo procedural. */
export const MODELO_POR_FORMA: Readonly<Record<string, TipoModeloProcedural>> = {
  monitor: 'monitor_signos', camara: 'camara_vigilancia', bomba: 'bomba_infusion', pulsera: 'pulsera',
  gateway: 'gateway_ble', router: 'router_ap', oximetro: 'oximetro', tv: 'tv',
};

/** Equipos del plano que se dibujan con la gammacámara genérica (no hay GLB con licencia compatible). */
export const PATRON_GAMMACAMARA = /gammac[aá]mara|gamma\s*c[aá]mara|gamma\s*camera|\bspect\b|anger|centellogra|gammagraf/i;

// ── Caja envolvente (para pruebas y para colocar etiquetas) ──

type V3 = [number, number, number];
const rotar = (v: V3, r: V3 = [0, 0, 0]): V3 => {
  // Babylon: RotationYawPitchRoll = Rz(roll) · Rx(pitch) · Ry(yaw), vectores fila.
  let [x, y, z] = v;
  const [rx, ry, rz] = r;
  let c = Math.cos(rz), s = Math.sin(rz);
  [x, y] = [x * c - y * s, x * s + y * c];
  c = Math.cos(rx); s = Math.sin(rx);
  [y, z] = [y * c - z * s, y * s + z * c];
  c = Math.cos(ry); s = Math.sin(ry);
  [x, z] = [x * c + z * s, -x * s + z * c];
  return [x, y, z];
};

function extremosLocales(p: Pieza): { min: V3; max: V3 } {
  const [a, b] = p.d;
  switch (p.f) {
    case 'caja': return { min: [-a / 2, -b / 2, -p.d[2] / 2], max: [a / 2, b / 2, p.d[2] / 2] };
    case 'cilindro': { const r = Math.max(a, p.d[2]) / 2; return { min: [-r, -b / 2, -r], max: [r, b / 2, r] }; }
    case 'esfera': return { min: [-a / 2, -a / 2, -a / 2], max: [a / 2, a / 2, a / 2] };
    case 'semiesfera': return { min: [-a / 2, 0, -a / 2], max: [a / 2, a / 2, a / 2] };
    case 'toro': { const r = a / 2 + b / 2; return { min: [-r, -b / 2, -r], max: [r, b / 2, r] }; }
  }
}

export function cajaEnvolvente(piezas: readonly Pieza[]): { min: V3; max: V3; tam: V3 } {
  const min: V3 = [Infinity, Infinity, Infinity], max: V3 = [-Infinity, -Infinity, -Infinity];
  for (const p of piezas) {
    const e = extremosLocales(p);
    for (const ix of [0, 1]) for (const iy of [0, 1]) for (const iz of [0, 1]) {
      const v = rotar([ix ? e.max[0] : e.min[0], iy ? e.max[1] : e.min[1], iz ? e.max[2] : e.min[2]], p.r);
      for (let k = 0; k < 3; k++) { const w = v[k] + p.p[k]; if (w < min[k]) min[k] = w; if (w > max[k]) max[k] = w; }
    }
  }
  return { min, max, tam: [max[0] - min[0], max[1] - min[1], max[2] - min[2]] };
}

// ── Mobiliario por omisión del cuarto ──

export interface ModeloColocado {
  id: string;
  tipo: TipoModeloProcedural;
  /** Plano (m): x al este, y al sur; z = base (piso) o centro según el anclaje. */
  x_m: number; y_m: number; z_m: number;
  /** Guiñada en la escena (rad, convención Babylon). */
  rotY: number;
  etiqueta?: string;
}

/**
 * Mobiliario alrededor del paciente (centro del torso en el plano, m). La cama va a lo largo de x con la cabecera al
 * oeste, como en el cuarto de ejemplo. Con `cuartoEjemplo` se agregan el baño (sanitario, lavabo), la mampara junto a
 * la puerta, el monitor de área y, en el pasillo, la mesa de enfermería con el contaminómetro y la cámara de ionización.
 */
export function mobiliarioCuarto(paciente: { x_m: number; y_m: number }, cuartoEjemplo = false): ModeloColocado[] {
  const { x_m: px, y_m: py } = paciente;
  // En la escena Z = −y del plano; rotY = θ hace que +Z local mire a (sin θ, cos θ) en (X, Z) de la escena.
  const NORTE = 0, SUR = PI, ESTE = PI / 2, OESTE = -PI / 2;
  const m: ModeloColocado[] = [
    { id: 'cama', tipo: 'cama_hospital', x_m: px + 0.15, y_m: py, z_m: 0, rotY: 0 },
    { id: 'buro', tipo: 'buro', x_m: px - 0.7, y_m: py - 0.78, z_m: 0, rotY: SUR },
    { id: 'silla', tipo: 'silla', x_m: px - 0.2, y_m: py + 1.05, z_m: 0, rotY: NORTE },
    // Cubierta en voladizo sobre la cama (local +X → norte) y la base del lado del pasillo.
    { id: 'mesa-puente', tipo: 'mesa_puente', x_m: px + 0.8, y_m: py + 0.7, z_m: 0, rotY: OESTE },
  ];
  if (cuartoEjemplo) {
    m.push(
      { id: 'mampara', tipo: 'mampara_plomada', x_m: 4.4, y_m: 5.6, z_m: 0, rotY: NORTE + 0.5 },
      { id: 'sanitario', tipo: 'sanitario', x_m: 7.55, y_m: 2.38, z_m: 0, rotY: SUR },
      { id: 'lavabo', tipo: 'lavabo', x_m: 6.38, y_m: 3.1, z_m: 0, rotY: ESTE },
      { id: 'detector-area', tipo: 'detector_area', x_m: 5.87, y_m: 5.9, z_m: 1.6, rotY: OESTE, etiqueta: 'Monitor de área' },
      { id: 'mesa-enfermeria', tipo: 'mesa', x_m: 3.0, y_m: 7.15, z_m: 0, rotY: NORTE },
      { id: 'contaminometro', tipo: 'contaminometro', x_m: 2.8, y_m: 7.15, z_m: 0.75, rotY: NORTE, etiqueta: 'Contaminómetro' },
      { id: 'camara-ionizacion', tipo: 'camara_ionizacion', x_m: 3.2, y_m: 7.15, z_m: 0.75, rotY: NORTE, etiqueta: 'Cámara de ionización' },
    );
  }
  return m;
}

/** Guiñada para que el frente (+Z local) del equipo mire a un punto del plano (m). */
export function rotYHacia(desde: { x_m: number; y_m: number }, hacia: { x_m: number; y_m: number }): number {
  const dX = hacia.x_m - desde.x_m, dZ = -(hacia.y_m - desde.y_m);
  return Math.hypot(dX, dZ) < 1e-9 ? 0 : Math.atan2(dX, dZ);
}
