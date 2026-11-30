/**
 * Efectos de la radiación sobre la electrónica en TODOS los tipos de sala (bandera VITE_ELECTRONICA_SALAS, apagada por
 * omisión; vive dentro del panel de VITE_ELECTRONICA_TID_3D). Documentación: docs/ELECTRONICA-SALAS.md.
 *
 * Generaliza el modelo del cuarto de I-131 (electronicaTID.ts, que se conserva tal cual) a 12 salas más: LINAC,
 * ciclotrón, Gamma Knife, gammacámara/SPECT, PET/CT, cuarto de inyección, radiofarmacia, CT, arco en C, HDR, rayos X y
 * mamografía. Para cada sala hay fuentes (espectro y término fuente con su carga de trabajo editable), equipos típicos
 * que permanecen en la sala y un ejemplo sintético de geometría.
 *
 * En un punto p (equipo o celda de la malla), por año:
 *
 *   D_Si(p)  = Σ_f  K1m_f · (Si/aire)_f · T_muros(p) · T_local,f(p) / d_f(p)²          Gy(Si)/año (dosis total ionizante)
 *   Φ_n(p)   = Σ_f  N_f [ T_n(p) / (4π d²) + 1{dentro} · (5.4 + 1.3) / (2π S) ]        n/cm²/año (McCall; NCRP 79/151)
 *   Φ_eq(p)  = Σ_f  N_f [ T_n / (4π d²) + 1{dentro} · (0.3·5.4 + 0.01·1.3) / (2π S) ]  n/cm²/año equivalentes a 1 MeV (NIEL)
 *   SEU/año  = Φ_n · σ_bit · bits                                                         eventos singulares (orden de magnitud)
 *
 * K1m_f: kerma en aire a 1 m de la fuente f por año (sin blindaje); T_muros: cociente con/sin barreras del motor de
 * dosis (`doseFieldEngine`) con la modalidad de la sala y las MISMAS capas que ve el mapa RF; T_local: blindaje propio
 * de la fuente (celda caliente, dispensador, autoblindaje del ciclotrón) para los equipos que no están dentro de él;
 * N_f: neutrones emitidos al año; S: superficie interior de la sala; T_n: transmisión de neutrones por el concreto y el
 * ladrillo que cruza la recta fuente-punto.
 *
 * Es un cálculo de ORDEN DE MAGNITUD para decidir dónde poner un equipo: no sustituye la medición con la cámara de
 * ionización calibrada de cada sitio (que el diálogo usa para calibrar cada fuente), ni un dosímetro TLD/OSL pegado al
 * equipo, ni la ficha del fabricante.
 */
import type { Barrier, RadiationSource } from '@/types/radshield';
import { MODALITIES } from '@/types/radshield';
import { dosisEnPunto } from '@/lib/doseFieldEngine';
import { NCRP_DESIGN_GOALS } from '@/lib/ncrpOccupancy';
import { UMBRALES_COMPONENTE, type ClaseComponente, type EstadoRF, type MallaRef, type Semaforo } from './electronicaTID';

// ───────────────────────────── Evidencia ─────────────────────────────

/** Nivel de evidencia de cada número: norma, publicación revisada por pares, ficha del fabricante u opinión de expertos. */
export type NivelEvidencia = 'norma' | 'publicado' | 'fabricante' | 'OE';
export const TEXTO_EVIDENCIA: Readonly<Record<NivelEvidencia, string>> = {
  norma: 'norma / guía', publicado: 'publicado (revisado por pares)', fabricante: 'fabricante', OE: 'opinión de expertos (orden de magnitud)',
};

/** Referencias verificadas (DOI comprobado en Crossref el 29-11-2026; PMID donde existe). */
export const REFERENCIAS_SALAS = {
  tg203: 'Miften M et al. AAPM TG-203. Med Phys 2019;46(12):e757. doi:10.1002/mp.13838. PMID 31571229',
  tg34: 'Marbach JR et al. AAPM TG-34. Med Phys 1994;21(1):85-90. doi:10.1118/1.597259',
  elders: 'Elders J et al. Europace 2013;15(1):60-65. doi:10.1093/europace/eus197',
  wilkinson: 'Wilkinson JD et al. IEEE Trans Device Mater Reliab 2005;5(3):449-451. doi:10.1109/TDMR.2005.858342',
  baumann: 'Baumann RC. IEEE Trans Device Mater Reliab 2005;5(3):305-316. doi:10.1109/TDMR.2005.853449',
  srour: 'Srour JR, Marshall CJ, Marshall PW. IEEE TNS 2003;50(3):653-670. doi:10.1109/TNS.2003.813197',
  oldham: 'Oldham TR, McLean FB. IEEE TNS 2003;50(3):483-499. doi:10.1109/TNS.2003.812927',
  gerardin: 'Gerardin S et al. IEEE TNS 2013;60(3):1953-1969. doi:10.1109/TNS.2013.2254497',
  girard: 'Girard S et al. IEEE TNS 2013;60(3):2015-2036. doi:10.1109/TNS.2012.2235464',
  johnston: 'Johnston AH. IEEE TNS 2013;60(3):2054-2073. doi:10.1109/TNS.2013.2259504',
  naseri: 'Naseri A, Mesbahi A. Rep Pract Oncol Radiother 2010;15(5):138-144. doi:10.1016/j.rpor.2010.08.003',
  konheiser: 'Konheiser J et al. Source term ... 18F-production ... HZDR. arXiv:1903.02453 (J Radiol Prot); IAEA-TECDOC-1211',
  smithStabin: 'Smith DS, Stabin MG. Health Phys 2012;102(3):271-291. doi:10.1097/HP.0b013e318235153a',
  nist: 'NIST X-Ray Mass Attenuation Coefficients (Hubbell & Seltzer), Si (Z=14) y aire',
  ncrp147: 'NCRP Report 147 (2004): κ_cabeza 9×10⁻⁵ cm⁻¹, κ_cuerpo 3×10⁻⁴ cm⁻¹ (dispersión del CT por DLP)',
  ncrp151: 'NCRP Report 151 (2005): fuga del cabezal 0.1 %, fórmula de McCall para la fluencia de neutrones en la sala',
  jesd89: 'JEDEC JESD89B: flujo de referencia a nivel del mar ≈ 13 n/cm²/h (> 10 MeV, Nueva York)',
} as const;

// ───────────────────────────── Componentes: TID, NIEL y SEU ─────────────────────────────

export type ClaseSala = ClaseComponente | 'ledFibra' | 'memoriaVolatil' | 'cied';

export interface UmbralSala {
  clase: ClaseSala;
  nombre: string;
  /** Primera degradación medible por dosis total ionizante (Gy(Si)). */
  inicio_Gy: number;
  falla_Gy: number;
  efecto: string;
  /** Fluencia equivalente a 1 MeV (n/cm²) en la que empieza el daño por desplazamiento; Infinity = no aplica. */
  inicioNIEL_n_cm2: number;
  /**
   * Sección eficaz de evento singular por Mbit equivalente de SRAM (cm²/Mbit); 0 = no aplica. Los bits de cada equipo se
   * dan en Mbit equivalentes de SRAM (la DRAM es ≈ 100 veces menos sensible por bit; opinión de expertos).
   */
  sigmaSEU_cm2_Mbit: number;
  fuente: string;
  evidencia: NivelEvidencia;
}

const T = UMBRALES_COMPONENTE;
/**
 * Umbrales por familia de componentes. TID: los del cuarto de I-131 (extremo bajo de lo publicado para electrónica
 * comercial). NIEL y SEU: orden de magnitud a partir de las revisiones citadas (opinión de expertos en el número exacto).
 */
export const UMBRALES_SALAS: Readonly<Record<ClaseSala, UmbralSala>> = {
  sensorImagen: { ...T.sensorImagen, inicioNIEL_n_cm2: 1e9, sigmaSEU_cm2_Mbit: 0, efecto: `${T.sensorImagen.efecto}; con neutrones, píxeles calientes y pérdida de transferencia de carga (CCD) desde ~10⁹ n/cm²`, fuente: `${T.sensorImagen.fuente}; ${REFERENCIAS_SALAS.srour}`, evidencia: 'publicado' },
  flash: { ...T.flash, inicioNIEL_n_cm2: 1e13, sigmaSEU_cm2_Mbit: 0, fuente: REFERENCIAS_SALAS.gerardin, evidencia: 'publicado' },
  mosfetBipolar: { ...T.mosfetBipolar, inicioNIEL_n_cm2: 1e11, sigmaSEU_cm2_Mbit: 0, efecto: `${T.mosfetBipolar.efecto}; los bipolares pierden ganancia por desplazamiento desde ~10¹¹ n/cm²`, fuente: `${REFERENCIAS_SALAS.oldham}; ${REFERENCIAS_SALAS.srour}`, evidencia: 'publicado' },
  fpgaMcu: { ...T.fpgaMcu, inicioNIEL_n_cm2: 1e13, sigmaSEU_cm2_Mbit: 1e-8, efecto: `${T.fpgaMcu.efecto}; eventos singulares (SEU) en SRAM y configuración de FPGA, y posible latch-up (SEL) que pide cortar la energía`, fuente: `${T.fpgaMcu.fuente}; ${REFERENCIAS_SALAS.baumann}`, evidencia: 'publicado' },
  lcd: { ...T.lcd, inicioNIEL_n_cm2: Infinity, sigmaSEU_cm2_Mbit: 0, evidencia: 'OE' },
  bateria: { ...T.bateria, inicioNIEL_n_cm2: Infinity, sigmaSEU_cm2_Mbit: 0, evidencia: 'OE' },
  ledFibra: {
    clase: 'ledFibra', nombre: 'LED, optoacoplador y fibra óptica', inicio_Gy: 100, falla_Gy: 10000,
    efecto: 'fibra: atenuación inducida (muy dependiente del dopante; las dopadas con P son las peores); LED y optoacopladores: pierden luz por desplazamiento desde ~10¹⁰ n/cm²',
    inicioNIEL_n_cm2: 1e10, sigmaSEU_cm2_Mbit: 0, fuente: `${REFERENCIAS_SALAS.girard}; ${REFERENCIAS_SALAS.johnston}`, evidencia: 'publicado',
  },
  memoriaVolatil: {
    clase: 'memoriaVolatil', nombre: 'DRAM / SRAM de PC, router o UPS', inicio_Gy: 300, falla_Gy: 1000,
    efecto: 'eventos singulares (bits volteados, cuelgues); con ECC se corrigen. TID: fugas y aumento de corriente',
    inicioNIEL_n_cm2: 1e13, sigmaSEU_cm2_Mbit: 1e-8, fuente: `${REFERENCIAS_SALAS.baumann}; ${REFERENCIAS_SALAS.wilkinson}`, evidencia: 'OE',
  },
  cied: {
    clase: 'cied', nombre: 'Dispositivo cardiaco implantable (marcapasos / DAI)', inicio_Gy: 2, falla_Gy: 5,
    efecto: 'TG-203: < 2 Gy riesgo bajo, 2–5 Gy medio, > 5 Gy alto; con neutrones (> 10 MV o protones) siempre alto (reinicios y errores de memoria sin umbral)',
    inicioNIEL_n_cm2: Infinity, sigmaSEU_cm2_Mbit: 0, fuente: `${REFERENCIAS_SALAS.tg203}; ${REFERENCIAS_SALAS.tg34}; ${REFERENCIAS_SALAS.elders}`, evidencia: 'norma',
  },
};

/** Categoría de riesgo AAPM TG-203 (Tabla VI) para un paciente con DCEI. La dosis al dispositivo la da el plan de tratamiento. */
export type CategoriaTG203 = 'bajo' | 'medio' | 'alto';
export function categoriaTG203(dosisDispositivo_Gy: number, dependienteMarcapasos: boolean, neutrones: boolean): CategoriaTG203 {
  if (neutrones || dosisDispositivo_Gy > 5) return 'alto';
  if (dosisDispositivo_Gy >= 2 || dependienteMarcapasos) return 'medio';
  return 'bajo';
}

// ───────────────────────────── Fuentes ─────────────────────────────

export interface FuenteSala {
  id: string;
  nombre: string;
  espectro: string;
  /** Energía efectiva (keV) para el cociente Si/aire y el plomo. */
  E_keV: number;
  /** Posición respecto al punto de referencia de la sala (m: +x este, +y sur) y altura (m). */
  dx_m: number; dy_m: number; z_m: number;
  /** Kerma en aire a 1 m por año, sin blindaje (Gy). */
  K1m_Gy_anio: number;
  /** Para calibrar con la cámara de ionización: tasa a 1 m durante la operación (µGy/h) o kerma por evento a 1 m (µGy). */
  tasa1m_uGy_h?: number;
  porEvento1m_uGy?: number;
  /** Cociente (μen/ρ)_Si / (μen/ρ)_aire a E_keV (NIST). */
  siSobreAire: number;
  /** Capa hemirreductora en plomo (mm) para recomendar blindaje local. */
  hvlPb_mm: number;
  /** Blindaje propio de la fuente para los equipos que NO están dentro de él (celda, dispensador, autoblindaje). */
  transmisionLocal?: number;
  /** Neutrones emitidos al año. */
  neutrones_anio?: number;
  transmisionLocalNeutrones?: number;
  /** Activación residual (después del haz). */
  residual?: boolean;
  evidencia: NivelEvidencia;
  ref: string;
}

/** Cociente Si/aire de NIST (interpolado en log-log). Tabla verificada el 29-11-2026. */
const SI_AIRE: [number, number][] = [
  [15, 9.794 / 1.334], [20, 4.076 / 0.5389], [30, 1.164 / 0.1537], [40, 0.4782 / 0.06833], [50, 0.243 / 0.04098],
  [60, 0.1434 / 0.03041], [80, 0.06896 / 0.02407], [100, 0.04513 / 0.02325], [150, 0.03086 / 0.02496], [200, 0.02905 / 0.02672],
  [300, 0.02932 / 0.02872], [400, 0.02968 / 0.02949], [500, 0.02971 / 0.02966], [600, 0.02951 / 0.02953], [800, 0.02875 / 0.02882],
  [1000, 0.02778 / 0.02789], [1250, 0.02652 / 0.02666], [2000, 0.02345 / 0.02345],
];
export function siSobreAire(E_keV: number): number {
  if (E_keV <= SI_AIRE[0][0]) return SI_AIRE[0][1];
  if (E_keV >= SI_AIRE[SI_AIRE.length - 1][0]) return SI_AIRE[SI_AIRE.length - 1][1];
  for (let k = 1; k < SI_AIRE.length; k++) {
    const [e1, r1] = SI_AIRE[k];
    if (E_keV <= e1) {
      const [e0, r0] = SI_AIRE[k - 1];
      const w = Math.log(E_keV / e0) / Math.log(e1 / e0);
      return Math.exp(Math.log(r0) + w * Math.log(r1 / r0));
    }
  }
  return 1;
}

/** Γ del catálogo de modalidades de RadShield (µ·m²/(MBq·h)), el mismo que usa el cálculo de blindaje. */
export function gammaModalidad(id: string): number {
  const m = MODALITIES.find((x) => x.id === id);
  if (!m || m.doseRateConstant === undefined) throw new Error(`Modalidad ${id} no encontrada`);
  return m.doseRateConstant;
}

/** Horas equivalentes a la tasa inicial de un radionúclido entre t0 y t0+Δ (h): ∫ e^{−λt} dt. */
export function horasEquivalentes(t12_h: number, t0_h: number, duracion_h: number): number {
  const l = Math.LN2 / t12_h;
  return (Math.exp(-l * t0_h) * (1 - Math.exp(-l * Math.max(0, duracion_h)))) / l;
}

const T12_F18_H = 109.77 / 60;
const T12_TC99M_H = 6.007;
const T12_IR192_D = 73.83;

// ───────────────────────────── Equipos ─────────────────────────────

export type FormaEquipoSala =
  | 'monitor' | 'camara' | 'bomba' | 'pulsera' | 'gateway' | 'router' | 'oximetro' | 'tv'
  | 'pc' | 'ups' | 'robot' | 'inyector' | 'sensor' | 'telefono' | 'activimetro' | 'detector';

export interface EquipoSala {
  id: string;
  nombre: string;
  forma: FormaEquipoSala;
  componentes: ClaseSala[];
  /** Memoria sensible a eventos singulares (Mbit), para la tasa de SEU. */
  bitsSensibles_Mbit: number;
  servicioRF: string;
  /** Si su función depende de la red inalámbrica (telemetría, alarma, video). */
  requiereRF: boolean;
  dx_m: number; dy_m: number; z_m: number;
  tam_m: [number, number, number];
  ubicacion: 'sala' | 'paciente' | 'fuera';
  /** Blindaje propio del equipo (mampara, caja plomada), en mm de plomo equivalente, frente a todas las fuentes. */
  blindajePropio_mmPb?: number;
  /** Id de la fuente dentro de cuyo blindaje local está (p. ej. el módulo de síntesis dentro de la celda). */
  dentroDe?: string;
  /** Como en el I-131: la posición sale del emisor RF de ese servicio (AP o gateway del pasillo). */
  enEmisorDe?: string;
  nota?: string;
}

const eq = (e: EquipoSala): EquipoSala => e;
// Plantillas genéricas (posición por sala).
const CAMARA = (dx: number, dy: number, extra: Partial<EquipoSala> = {}) => eq({ id: 'camara', nombre: 'Cámara de vigilancia (CCTV IP)', forma: 'camara', componentes: ['sensorImagen', 'flash', 'fpgaMcu', 'ledFibra'], bitsSensibles_Mbit: 4, servicioRF: 'wifi5', requiereRF: false, dx_m: dx, dy_m: dy, z_m: 2.6, tam_m: [0.12, 0.12, 0.2], ubicacion: 'sala', nota: 'suele ir por cable (PoE); el LED infrarrojo y el sensor son lo primero en degradarse', ...extra });
const MONITOR = (dx: number, dy: number, extra: Partial<EquipoSala> = {}) => eq({ id: 'monitor', nombre: 'Monitor de signos vitales', forma: 'monitor', componentes: ['flash', 'fpgaMcu', 'mosfetBipolar', 'lcd', 'bateria'], bitsSensibles_Mbit: 8, servicioRF: 'wmts608', requiereRF: true, dx_m: dx, dy_m: dy, z_m: 1.5, tam_m: [0.32, 0.26, 0.12], ubicacion: 'sala', ...extra });
const BOMBA = (dx: number, dy: number, extra: Partial<EquipoSala> = {}) => eq({ id: 'bomba', nombre: 'Bomba de infusión', forma: 'bomba', componentes: ['fpgaMcu', 'flash', 'mosfetBipolar', 'bateria'], bitsSensibles_Mbit: 8, servicioRF: 'wifi24', requiereRF: true, dx_m: dx, dy_m: dy, z_m: 1.1, tam_m: [0.2, 0.25, 0.15], ubicacion: 'sala', ...extra });
const TELEFONO = (dx: number, dy: number, extra: Partial<EquipoSala> = {}) => eq({ id: 'telefono', nombre: 'Teléfono / intercomunicador', forma: 'telefono', componentes: ['fpgaMcu', 'flash', 'lcd', 'mosfetBipolar'], bitsSensibles_Mbit: 4, servicioRF: 'wifi5', requiereRF: false, dx_m: dx, dy_m: dy, z_m: 1.4, tam_m: [0.2, 0.22, 0.06], ubicacion: 'sala', ...extra });
const SENSOR = (dx: number, dy: number, extra: Partial<EquipoSala> = {}) => eq({ id: 'sensor', nombre: 'Sensor IoT (temperatura, humedad, puerta) BLE', forma: 'sensor', componentes: ['fpgaMcu', 'flash', 'bateria'], bitsSensibles_Mbit: 2, servicioRF: 'ble', requiereRF: true, dx_m: dx, dy_m: dy, z_m: 2.2, tam_m: [0.08, 0.08, 0.03], ubicacion: 'sala', ...extra });
const UPS = (dx: number, dy: number, extra: Partial<EquipoSala> = {}) => eq({ id: 'ups', nombre: 'UPS / regulador', forma: 'ups', componentes: ['mosfetBipolar', 'fpgaMcu', 'bateria', 'memoriaVolatil'], bitsSensibles_Mbit: 1, servicioRF: 'wifi5', requiereRF: false, dx_m: dx, dy_m: dy, z_m: 0.3, tam_m: [0.25, 0.4, 0.45], ubicacion: 'sala', nota: 'la batería tolera kGy; la electrónica de control no', ...extra });
const PC = (dx: number, dy: number, extra: Partial<EquipoSala> = {}) => eq({ id: 'pc', nombre: 'PC / consola', forma: 'pc', componentes: ['memoriaVolatil', 'flash', 'fpgaMcu', 'mosfetBipolar', 'lcd'], bitsSensibles_Mbit: 1300, servicioRF: 'wifi5', requiereRF: false, dx_m: dx, dy_m: dy, z_m: 0.9, tam_m: [0.45, 0.4, 0.2], ubicacion: 'sala', nota: '16 GB de DRAM ≈ 1 300 Mbit equivalentes de SRAM; sin ECC, un SEU puede colgarla', ...extra });
const AP_PASILLO = eq({ id: 'router', nombre: 'Router / punto de acceso Wi-Fi', forma: 'router', componentes: ['flash', 'fpgaMcu', 'mosfetBipolar', 'memoriaVolatil'], bitsSensibles_Mbit: 24, servicioRF: 'wifi5', requiereRF: false, enEmisorDe: 'wifi5', dx_m: 0.35, dy_m: 0, z_m: 2.7, tam_m: [0.22, 0.05, 0.22], ubicacion: 'fuera' });
const GW_PASILLO = eq({ id: 'gateway', nombre: 'Gateway de telemetría BLE', forma: 'gateway', componentes: ['flash', 'fpgaMcu', 'mosfetBipolar'], bitsSensibles_Mbit: 4, servicioRF: 'ble', requiereRF: false, enEmisorDe: 'ble', dx_m: -0.35, dy_m: 0, z_m: 2.7, tam_m: [0.16, 0.05, 0.16], ubicacion: 'fuera' });
const INYECTOR_CONTRASTE = (dx: number, dy: number) => eq({ id: 'inyector', nombre: 'Inyector de medio de contraste', forma: 'inyector', componentes: ['fpgaMcu', 'flash', 'mosfetBipolar', 'lcd', 'bateria'], bitsSensibles_Mbit: 16, servicioRF: 'wifi24', requiereRF: false, dx_m: dx, dy_m: dy, z_m: 1.1, tam_m: [0.3, 0.5, 0.3], ubicacion: 'sala', nota: 'cabezal junto al gantry o la mesa' });

// ───────────────────────────── Salas ─────────────────────────────

export type TipoSala =
  | 'linac' | 'ciclotron' | 'gammaKnife' | 'spect' | 'petct' | 'i131' | 'inyeccion' | 'radiofarmacia'
  | 'ct' | 'arcoC' | 'hdr' | 'rx' | 'mamografia';

export interface CampoCarga {
  clave: string; etiqueta: string; valor: number; paso?: number; min?: number;
  evidencia: NivelEvidencia; ref?: string;
}

export interface EjemploSalaDef {
  ancho_m: number; largo_m: number;
  capas: { materialCode: string; thickness_mm: number }[];
  descripcion: string;
}

export interface DefSala {
  id: Exclude<TipoSala, 'i131'>;
  nombre: string;
  /** Modalidad del catálogo para la transmisión de los muros con el motor de dosis. */
  modalidad: string;
  /** Modalidades del plano que identifican esta sala (para ubicar la fuente en el plano del proyecto). */
  modalidadesPlano: string[];
  zRef_m: number;
  etiquetaRef: string;
  espectro: string;
  neutrones: string;
  activacion: string;
  carga: CampoCarga[];
  fuentes: (c: Readonly<Record<string, number>>) => FuenteSala[];
  equipos: EquipoSala[];
  ejemplo: EjemploSalaDef;
  /** Muestra la calculadora TG-203 (pacientes con marcapasos / DAI). */
  tg203: boolean;
  vidaUtil_anios: number;
}

const campo = (clave: string, etiqueta: string, valor: number, evidencia: NivelEvidencia, ref?: string, paso?: number): CampoCarga => ({ clave, etiqueta, valor, evidencia, ref, paso, min: 0 });

const fuentePaciente = (id: string, nombre: string, espectro: string, E_keV: number, gamma: number, A_MBq: number, pacientes: number, t12_h: number, t0_h: number, estancia_h: number, fCuerpo: number, hvlPb_mm: number, extra: Partial<FuenteSala> = {}): FuenteSala => {
  const tasa = gamma * A_MBq * fCuerpo; // µGy/h a 1 m al inyectar
  const horas = horasEquivalentes(t12_h, t0_h, estancia_h) * pacientes;
  return {
    id, nombre, espectro, E_keV, dx_m: 0, dy_m: 0, z_m: 1.0, K1m_Gy_anio: tasa * horas * 1e-6,
    tasa1m_uGy_h: tasa * Math.exp(-Math.LN2 * t0_h / t12_h), siSobreAire: siSobreAire(E_keV), hvlPb_mm,
    evidencia: 'OE', ref: 'Γ del catálogo de modalidades de RadShield; decaimiento físico durante la estancia', ...extra,
  };
};

export const SALAS: Readonly<Record<Exclude<TipoSala, 'i131'>, DefSala>> = {
  linac: {
    id: 'linac', nombre: 'Acelerador lineal (LINAC)', modalidad: 'linac-18mv', modalidadesPlano: ['linac-6mv', 'linac-10mv', 'linac-15mv', 'linac-18mv'],
    zRef_m: 1.3, etiquetaRef: 'Isocentro',
    espectro: 'Fotones de MV: fuga del cabezal (≈ 1–2 MeV) y dispersión del paciente (≈ 0.3–0.5 MeV a 90°). Con > 10 MV, fotoneutrones (evaporación ≈ 1 MeV) y activación del cabezal',
    neutrones: 'Sí, si la energía alta es > 10 MV: Q del modelo de acelerador (n/Gy en el isocentro); fluencia de McCall (directa + dispersa + térmica)',
    activacion: 'Cabezal, colimadores y aire: tasa residual de µSv/h tras el haz de alta energía (medir con la cámara de ionización al terminar)',
    carga: [
      campo('W_Gy_sem', 'Carga W (Gy/sem en isocentro)', 450, 'OE', 'carga típica; usar la del sitio (NCRP 151)', 50),
      campo('semanas', 'Semanas/año', 50, 'OE'),
      campo('fugaCabezal', 'Fuga del cabezal (fracción a 1 m)', 1e-3, 'norma', REFERENCIAS_SALAS.ncrp151, 1e-4),
      campo('C_IMRT', 'Factor IMRT/VMAT sobre la fuga', 2, 'OE', 'NCRP 151 propone 2–10 según la técnica', 0.5),
      campo('aDisp', 'Dispersión del paciente a 1 m (fracción)', 1e-3, 'OE', 'orden de magnitud a 30–90°, campo de 20×20 cm', 1e-4),
      campo('tasa_Gy_min', 'Tasa de dosis (Gy/min en isocentro)', 6, 'fabricante', undefined, 1),
      campo('energiaAlta_MV', 'Energía alta (MV; < 10 = sin neutrones)', 15, 'fabricante', undefined, 1),
      campo('fAltaE', 'Fracción de la carga en energía alta', 0.25, 'OE', undefined, 0.05),
      campo('Q_n_Gy', 'Q de fotoneutrones (n/Gy en isocentro)', 0.5e12, 'publicado', `${REFERENCIAS_SALAS.naseri} (0.14–1.2×10¹² a 15–18 MV según modelo)`, 0.1e12),
      campo('residual_uGy_h', 'Activación residual a 1 m (µGy/h)', 10, 'OE', 'medir con la cámara de ionización 1–2 min tras el haz', 1),
      campo('horasResidual', 'Horas/año con activación residual', 1000, 'OE', undefined, 100),
    ],
    fuentes: (c) => {
      const W = c.W_Gy_sem * c.semanas;
      const horas = W / Math.max(0.1, c.tasa_Gy_min) / 60;
      const conN = c.energiaAlta_MV >= 10 && c.fAltaE > 0;
      const fuga = c.fugaCabezal * c.C_IMRT * W;
      const disp = c.aDisp * W;
      const out: FuenteSala[] = [
        { id: 'fuga', nombre: 'Fuga del cabezal', espectro: 'MV, ≈ 1.5 MeV efectiva', E_keV: 1500, dx_m: 0, dy_m: 0, z_m: 1.3, K1m_Gy_anio: fuga, tasa1m_uGy_h: (fuga * 1e6) / horas, siSobreAire: siSobreAire(1500), hvlPb_mm: 16, evidencia: 'norma', ref: REFERENCIAS_SALAS.ncrp151 },
        { id: 'dispersion', nombre: 'Dispersión del paciente', espectro: '≈ 0.5 MeV a 90°', E_keV: 500, dx_m: 0, dy_m: 0, z_m: 1.3, K1m_Gy_anio: disp, tasa1m_uGy_h: (disp * 1e6) / horas, siSobreAire: siSobreAire(500), hvlPb_mm: 5, evidencia: 'OE', ref: 'orden de magnitud (NCRP 151, cociente de dispersión)' },
      ];
      if (conN) {
        out.push({ id: 'neutrones', nombre: `Fotoneutrones (${c.energiaAlta_MV} MV)`, espectro: 'evaporación ≈ 1 MeV + dispersos y térmicos en la sala', E_keV: 1000, dx_m: 0, dy_m: 0, z_m: 1.3 + 1.0, K1m_Gy_anio: 0, siSobreAire: 1, hvlPb_mm: Infinity, neutrones_anio: c.Q_n_Gy * W * c.fAltaE, evidencia: 'publicado', ref: `${REFERENCIAS_SALAS.naseri}; ${REFERENCIAS_SALAS.ncrp151}` });
        out.push({ id: 'activacion', nombre: 'Activación residual (cabezal)', espectro: 'γ de Al-28, Na-24, Cu-62… (≈ 1 MeV)', E_keV: 1000, dx_m: 0, dy_m: 0, z_m: 2.3, K1m_Gy_anio: c.residual_uGy_h * c.horasResidual * 1e-6, tasa1m_uGy_h: c.residual_uGy_h, siSobreAire: 1, hvlPb_mm: 10, residual: true, evidencia: 'OE', ref: 'medir con la cámara de ionización del sitio' });
      }
      return out;
    },
    equipos: [
      CAMARA(-3.1, -3.1), CAMARA(3.1, -3.1, { id: 'camara2', nombre: 'Cámara de vigilancia 2 (CCTV IP)' }),
      eq({ id: 'sgrt', nombre: 'Cámara 3D de guía por superficie (SGRT)', forma: 'camara', componentes: ['sensorImagen', 'fpgaMcu', 'ledFibra', 'mosfetBipolar'], bitsSensibles_Mbit: 64, servicioRF: 'wifi5', requiereRF: false, dx_m: 0, dy_m: 2.6, z_m: 2.8, tam_m: [0.3, 0.12, 0.15], ubicacion: 'sala', nota: 'en el techo, a los pies de la mesa; cableada' }),
      eq({ id: 'laser', nombre: 'Láser de posicionamiento', forma: 'sensor', componentes: ['ledFibra', 'fpgaMcu', 'mosfetBipolar'], bitsSensibles_Mbit: 1, servicioRF: 'wifi5', requiereRF: false, dx_m: -3.3, dy_m: 0, z_m: 1.3, tam_m: [0.12, 0.18, 0.1], ubicacion: 'sala' }),
      MONITOR(2.6, -2.4, { nombre: 'Monitor en sala (pantalla del paciente/posicionamiento)', forma: 'monitor', componentes: ['lcd', 'fpgaMcu', 'flash', 'mosfetBipolar'], servicioRF: 'wifi5', requiereRF: false, z_m: 1.9 }),
      TELEFONO(3.3, 2.4),
      SENSOR(-3.3, 3.0),
      UPS(3.2, 3.1, { nota: 'mejor en el cuarto técnico, fuera del búnker' }),
      PC(0, 4.5, { ubicacion: 'fuera', nombre: 'PC de la consola de tratamiento' }),
      AP_PASILLO,
    ],
    ejemplo: { ancho_m: 7, largo_m: 7, capas: [{ materialCode: 'CONCRETE235', thickness_mm: 1500 }], descripcion: 'búnker de 7 × 7 m con muros secundarios de 1.5 m de concreto (sin laberinto)' },
    tg203: true, vidaUtil_anios: 10,
  },

  ciclotron: {
    id: 'ciclotron', nombre: 'Ciclotrón (bóveda)', modalidad: 'cyclotron-16mev', modalidadesPlano: ['cyclotron-16mev', 'cyclotron-11mev'],
    zRef_m: 1.2, etiquetaRef: 'Blanco del ciclotrón',
    espectro: 'Neutrones rápidos de (p,n) (evaporación, ≈ 1–2 MeV), γ prontos (hasta varios MeV) y 511 keV del F-18 producido; activación del blanco (Havar, Co-56/57/58) y del concreto (Eu-152, Co-60)',
    neutrones: 'Sí: rendimiento ≈ 1–3×10¹⁰ n/s por µA a 18 MeV en H₂¹⁸O; con autoblindaje la fluencia fuera de él baja ~10³ veces',
    activacion: 'Blanco, láminas y bóveda: tasa residual de µSv/h a mSv/h al abrir el autoblindaje (medir con la cámara de ionización)',
    carga: [
      campo('I_uA', 'Corriente del haz (µA)', 40, 'fabricante', undefined, 5),
      campo('horasHaz', 'Horas de haz/año', 500, 'OE', '≈ 2 h/día, 250 días', 50),
      campo('Yn_n_s_uA', 'Neutrones (n/s por µA)', 2e10, 'publicado', REFERENCIAS_SALAS.konheiser, 1e9),
      campo('gamma_mGy_h_uA', 'γ prontos a 1 m (mGy/h por µA)', 50, 'OE', 'medir o tomar del plan de sitio del fabricante', 5),
      campo('autoblindado', 'Autoblindado (1 = sí, 0 = no)', 1, 'fabricante', undefined, 1),
      campo('tAutoblindaje', 'Transmisión del autoblindaje', 1e-3, 'OE', 'tomar del plan de sitio del fabricante', 1e-4),
      campo('residual_uGy_h', 'Activación residual a 1 m (µGy/h)', 100, 'OE', 'medir con la cámara de ionización', 10),
      campo('horasResidual', 'Horas/año con activación residual', 2000, 'OE', undefined, 100),
    ],
    fuentes: (c) => {
      const tl = c.autoblindado >= 0.5 ? c.tAutoblindaje : 1;
      const gamma = c.gamma_mGy_h_uA * c.I_uA * 1000;
      return [
        { id: 'neutrones', nombre: 'Neutrones del blanco (p,n)', espectro: 'evaporación ≈ 1–2 MeV', E_keV: 1500, dx_m: 0, dy_m: 0, z_m: 1.2, K1m_Gy_anio: 0, siSobreAire: 1, hvlPb_mm: Infinity, neutrones_anio: c.Yn_n_s_uA * c.I_uA * 3600 * c.horasHaz, transmisionLocalNeutrones: tl, evidencia: 'publicado', ref: REFERENCIAS_SALAS.konheiser },
        { id: 'gamma', nombre: 'γ prontos y 511 keV del blanco', espectro: 'γ prontos (MeV) + 511 keV', E_keV: 800, dx_m: 0, dy_m: 0, z_m: 1.2, K1m_Gy_anio: gamma * c.horasHaz * 1e-6, tasa1m_uGy_h: gamma, siSobreAire: siSobreAire(800), hvlPb_mm: 8, transmisionLocal: tl, evidencia: 'OE', ref: 'plan de sitio del fabricante; medir' },
        { id: 'activacion', nombre: 'Activación (blanco y bóveda)', espectro: '511 keV, Co-56/57/58, Mn-52/54, Eu-152', E_keV: 600, dx_m: 0, dy_m: 0, z_m: 1.2, K1m_Gy_anio: c.residual_uGy_h * c.horasResidual * 1e-6, tasa1m_uGy_h: c.residual_uGy_h, siSobreAire: 1, hvlPb_mm: 6, residual: true, evidencia: 'OE', ref: 'medir con la cámara de ionización del sitio' },
      ];
    },
    equipos: [
      CAMARA(-2.6, -2.6, { nota: 'en la bóveda: la más expuesta a neutrones; mejor fuera con mirilla o espejo' }),
      eq({ id: 'plc', nombre: 'Control del ciclotrón (PLC, E/S, vacío)', forma: 'pc', componentes: ['fpgaMcu', 'flash', 'mosfetBipolar', 'memoriaVolatil'], bitsSensibles_Mbit: 32, servicioRF: 'wifi5', requiereRF: false, dx_m: 1.8, dy_m: -1.5, z_m: 1.0, tam_m: [0.6, 1.8, 0.6], ubicacion: 'sala', nota: 'diseñado por el fabricante para la bóveda; anotar reinicios' }),
      eq({ id: 'detector', nombre: 'Monitor de área (detector γ/n)', forma: 'detector', componentes: ['fpgaMcu', 'flash', 'mosfetBipolar', 'lcd'], bitsSensibles_Mbit: 8, servicioRF: 'wifi5', requiereRF: false, dx_m: -2.5, dy_m: 1.5, z_m: 1.8, tam_m: [0.15, 0.25, 0.1], ubicacion: 'sala' }),
      SENSOR(2.5, 2.4),
      UPS(-2.5, 2.5),
      PC(0, 4.0, { ubicacion: 'fuera', nombre: 'PC de operación del ciclotrón' }),
      TELEFONO(1.5, 4.0, { ubicacion: 'fuera' }),
      AP_PASILLO,
    ],
    ejemplo: { ancho_m: 6, largo_m: 6, capas: [{ materialCode: 'CONCRETE235', thickness_mm: 1500 }], descripcion: 'bóveda de 6 × 6 m con 1.5 m de concreto; ciclotrón autoblindado' },
    tg203: false, vidaUtil_anios: 10,
  },

  gammaKnife: {
    id: 'gammaKnife', nombre: 'Gamma Knife (Co-60)', modalidad: 'gamma-knife', modalidadesPlano: ['gamma-knife'],
    zRef_m: 1.0, etiquetaRef: 'Unidad (foco)',
    espectro: 'γ de Co-60 (1.17 y 1.33 MeV): fuga de la unidad y dispersión del paciente durante el tratamiento',
    neutrones: 'No',
    activacion: 'No',
    carga: [
      campo('tasa_uGy_h', 'Tasa a 1 m de la unidad durante el haz (µGy/h)', 50, 'OE', 'MEDIR con la cámara de ionización calibrada a 1 m durante un tratamiento', 5),
      campo('horasHaz', 'Horas de haz/año', 400, 'OE', '≈ 300 pacientes × 80 min', 50),
    ],
    fuentes: (c) => [
      { id: 'fuga', nombre: 'Fuga y dispersión (Co-60)', espectro: '1.25 MeV', E_keV: 1250, dx_m: 0, dy_m: 0, z_m: 1.0, K1m_Gy_anio: c.tasa_uGy_h * c.horasHaz * 1e-6, tasa1m_uGy_h: c.tasa_uGy_h, siSobreAire: siSobreAire(1250), hvlPb_mm: 12, evidencia: 'OE', ref: `${REFERENCIAS_SALAS.smithStabin} (plomo); tasa a medir` },
    ],
    equipos: [
      eq({ id: 'ifmm', nombre: 'Cámara infrarroja de movimiento (IFMM)', forma: 'camara', componentes: ['sensorImagen', 'fpgaMcu', 'ledFibra'], bitsSensibles_Mbit: 64, servicioRF: 'wifi5', requiereRF: false, dx_m: 1.3, dy_m: 0, z_m: 1.5, tam_m: [0.25, 0.1, 0.1], ubicacion: 'sala', nota: 'la más cercana a la cabeza del paciente' }),
      CAMARA(-2.6, -2.1), MONITOR(1.6, -1.0), BOMBA(1.5, 0.8), TELEFONO(2.6, 2.0), SENSOR(-2.6, 2.0),
      PC(0, 3.5, { ubicacion: 'fuera', nombre: 'PC de la consola' }), AP_PASILLO,
    ],
    ejemplo: { ancho_m: 6, largo_m: 5, capas: [{ materialCode: 'CONCRETE235', thickness_mm: 500 }], descripcion: 'sala de 6 × 5 m con 0.5 m de concreto' },
    tg203: true, vidaUtil_anios: 10,
  },

  spect: {
    id: 'spect', nombre: 'Gammacámara / SPECT', modalidad: 'spect-tc99m', modalidadesPlano: ['spect-tc99m'],
    zRef_m: 1.0, etiquetaRef: 'Paciente en la camilla',
    espectro: 'γ de 140 keV (Tc-99m) del paciente; Si/aire ≈ 1.3', neutrones: 'No', activacion: 'No',
    carga: [
      campo('A_MBq', 'Actividad administrada (MBq)', 740, 'OE'),
      campo('pacientes', 'Pacientes/año', 2500, 'OE', undefined, 100),
      campo('retraso_h', 'Retraso inyección–estudio (h)', 2, 'OE', undefined, 0.5),
      campo('estancia_h', 'Tiempo en la sala (h)', 0.5, 'OE', undefined, 0.1),
      campo('fCuerpo', 'Autoatenuación del cuerpo', 1, 'OE', '1 = ninguna (conservador)', 0.05),
    ],
    fuentes: (c) => [fuentePaciente('paciente', 'Paciente con Tc-99m', '140 keV', 140, gammaModalidad('spect-tc99m'), c.A_MBq, c.pacientes, T12_TC99M_H, c.retraso_h, c.estancia_h, c.fCuerpo, 0.3)],
    equipos: [
      PC(2.3, -1.6, { nombre: 'Consola de adquisición en sala' }), MONITOR(-1.0, -0.8), BOMBA(-0.8, 0.7), CAMARA(2.6, -2.1),
      UPS(2.6, 2.0), TELEFONO(-2.6, 2.0), GW_PASILLO, AP_PASILLO,
    ],
    ejemplo: { ancho_m: 6, largo_m: 5, capas: [{ materialCode: 'CONCRETE235', thickness_mm: 150 }], descripcion: 'sala de 6 × 5 m con 150 mm de concreto' },
    tg203: false, vidaUtil_anios: 10,
  },

  petct: {
    id: 'petct', nombre: 'PET/CT', modalidad: 'pet-f18', modalidadesPlano: ['pet-f18', 'pet-gallium'],
    zRef_m: 1.0, etiquetaRef: 'Paciente en el gantry',
    espectro: '511 keV (F-18) del paciente y dispersión del CT (≈ 55 keV efectiva; Si/aire ≈ 5)', neutrones: 'No', activacion: 'No',
    carga: [
      campo('A_MBq', 'Actividad F-18 (MBq)', 370, 'OE'),
      campo('pacientes', 'Pacientes/año', 3000, 'OE', undefined, 100),
      campo('retraso_h', 'Captación antes del estudio (h)', 1, 'OE', undefined, 0.25),
      campo('estancia_h', 'Tiempo en la sala (h)', 0.4, 'OE', undefined, 0.1),
      campo('fCuerpo', 'Autoatenuación del cuerpo', 1, 'OE', undefined, 0.05),
      campo('DLP', 'DLP del CT (mGy·cm)', 600, 'OE', undefined, 50),
      campo('kappa', 'κ dispersión CT (cm⁻¹)', 3e-4, 'norma', REFERENCIAS_SALAS.ncrp147, 1e-5),
    ],
    fuentes: (c) => {
      const kCT = (c.kappa * c.DLP * c.pacientes) / 1000;
      return [
        fuentePaciente('paciente', 'Paciente con F-18', '511 keV', 511, gammaModalidad('pet-f18'), c.A_MBq, c.pacientes, T12_F18_H, c.retraso_h, c.estancia_h, c.fCuerpo, 5),
        { id: 'ct', nombre: 'Dispersión del CT', espectro: '≈ 55 keV efectiva', E_keV: 55, dx_m: 0, dy_m: 0, z_m: 1.0, K1m_Gy_anio: kCT, porEvento1m_uGy: c.kappa * c.DLP * 1000, siSobreAire: siSobreAire(55), hvlPb_mm: 0.3, evidencia: 'norma', ref: REFERENCIAS_SALAS.ncrp147 },
      ];
    },
    equipos: [INYECTOR_CONTRASTE(1.0, 0.8), MONITOR(-1.2, -0.8), BOMBA(-1.0, 0.8), CAMARA(3.1, -2.1), TELEFONO(3.2, 2.0), SENSOR(-3.2, 2.0), PC(0, 3.5, { ubicacion: 'fuera', nombre: 'Consola PET/CT' }), AP_PASILLO],
    ejemplo: { ancho_m: 7, largo_m: 5, capas: [{ materialCode: 'CONCRETE235', thickness_mm: 200 }, { materialCode: 'PB', thickness_mm: 6 }], descripcion: 'sala de 7 × 5 m con 200 mm de concreto y 6 mm de plomo' },
    tg203: false, vidaUtil_anios: 10,
  },

  inyeccion: {
    id: 'inyeccion', nombre: 'Cuarto de inyección / captación', modalidad: 'pet-f18', modalidadesPlano: ['pet-f18', 'pet-gallium', 'spect-tc99m'],
    zRef_m: 1.0, etiquetaRef: 'Paciente en el sillón',
    espectro: '511 keV (F-18) del paciente en reposo durante la captación; jeringa blindada', neutrones: 'No', activacion: 'No',
    carga: [
      campo('A_MBq', 'Actividad F-18 (MBq)', 370, 'OE'),
      campo('pacientes', 'Pacientes/año por cuarto', 1500, 'OE', undefined, 100),
      campo('estancia_h', 'Captación en el cuarto (h)', 1, 'OE', undefined, 0.25),
      campo('fCuerpo', 'Autoatenuación del cuerpo', 1, 'OE', undefined, 0.05),
    ],
    fuentes: (c) => [fuentePaciente('paciente', 'Paciente con F-18 en captación', '511 keV', 511, gammaModalidad('pet-f18'), c.A_MBq, c.pacientes, T12_F18_H, 0, c.estancia_h, c.fCuerpo, 5)],
    equipos: [
      eq({ id: 'inyector', nombre: 'Inyector automático de radiofármaco', forma: 'inyector', componentes: ['fpgaMcu', 'flash', 'mosfetBipolar', 'lcd', 'bateria'], bitsSensibles_Mbit: 64, servicioRF: 'wifi24', requiereRF: false, dx_m: 0.6, dy_m: -0.4, z_m: 1.0, tam_m: [0.4, 1.0, 0.5], ubicacion: 'sala', nota: 'su blindaje de tungsteno protege el vial, no su electrónica frente al paciente' }),
      MONITOR(-0.7, -0.5), eq({ id: 'tv', nombre: 'Televisión', forma: 'tv', componentes: ['flash', 'fpgaMcu', 'lcd', 'mosfetBipolar'], bitsSensibles_Mbit: 64, servicioRF: 'tvuhf', requiereRF: false, dx_m: 1.3, dy_m: 0, z_m: 1.8, tam_m: [0.08, 0.6, 1.0], ubicacion: 'sala' }),
      CAMARA(1.3, -1.3), BOMBA(-0.6, 0.5), TELEFONO(-1.3, 1.2), SENSOR(1.3, 1.3), GW_PASILLO,
    ],
    ejemplo: { ancho_m: 3, largo_m: 3, capas: [{ materialCode: 'CONCRETE235', thickness_mm: 150 }, { materialCode: 'PB', thickness_mm: 10 }], descripcion: 'cuarto de 3 × 3 m con 150 mm de concreto y 10 mm de plomo' },
    tg203: false, vidaUtil_anios: 10,
  },

  radiofarmacia: {
    id: 'radiofarmacia', nombre: 'Cuarto caliente / radiofarmacia', modalidad: 'pet-f18', modalidadesPlano: ['pet-f18'],
    zRef_m: 1.1, etiquetaRef: 'Mesa de trabajo',
    espectro: '511 keV del F-18 en la celda de síntesis y en el dispensador; viales en el activímetro', neutrones: 'No', activacion: 'No',
    carga: [
      campo('A_sintesis_GBq', 'F-18 por síntesis (GBq)', 150, 'OE', undefined, 10),
      campo('corridas', 'Síntesis/año', 250, 'OE', undefined, 10),
      campo('duracion_h', 'Duración de la síntesis (h)', 1, 'OE', undefined, 0.25),
      campo('pbCelda_mm', 'Plomo de la celda (mm)', 75, 'fabricante', undefined, 5),
      campo('A_vial_GBq', 'Vial en el dispensador (GBq)', 50, 'OE', undefined, 5),
      campo('horasDispensado', 'Horas/año de dispensado', 750, 'OE', undefined, 50),
      campo('pbDispensador_mm', 'Blindaje del dispensador (mm Pb eq.)', 50, 'fabricante', undefined, 5),
      campo('A_medida_MBq', 'Actividad típica medida en el activímetro (MBq)', 1000, 'OE', undefined, 100),
      campo('horasActivimetro', 'Horas/año con vial en el activímetro', 100, 'OE', undefined, 10),
    ],
    fuentes: (c) => {
      const g = gammaModalidad('pet-f18');
      const hvl = 5;
      const tasaS = g * c.A_sintesis_GBq * 1000;
      const tasaD = g * c.A_vial_GBq * 1000;
      const tasaA = g * c.A_medida_MBq;
      return [
        { id: 'sintesis', nombre: 'Celda de síntesis', espectro: '511 keV', E_keV: 511, dx_m: -1.6, dy_m: -1.2, z_m: 1.2, K1m_Gy_anio: tasaS * horasEquivalentes(T12_F18_H, 0, c.duracion_h) * c.corridas * 1e-6, tasa1m_uGy_h: tasaS, siSobreAire: 1, hvlPb_mm: hvl, transmisionLocal: 0.5 ** (c.pbCelda_mm / hvl), evidencia: 'OE', ref: `${REFERENCIAS_SALAS.smithStabin} (plomo)` },
        { id: 'dispensador', nombre: 'Dispensador (vial multidosis)', espectro: '511 keV', E_keV: 511, dx_m: 0.4, dy_m: -1.2, z_m: 1.1, K1m_Gy_anio: tasaD * 0.5 * c.horasDispensado * 1e-6, tasa1m_uGy_h: tasaD, siSobreAire: 1, hvlPb_mm: hvl, transmisionLocal: 0.5 ** (c.pbDispensador_mm / hvl), evidencia: 'OE', ref: 'actividad media ≈ 50 % de la inicial durante el dispensado' },
        { id: 'activimetro', nombre: 'Vial en el activímetro', espectro: '511 keV', E_keV: 511, dx_m: 1.4, dy_m: -1.2, z_m: 1.0, K1m_Gy_anio: tasaA * c.horasActivimetro * 1e-6, tasa1m_uGy_h: tasaA, siSobreAire: 1, hvlPb_mm: hvl, evidencia: 'OE', ref: 'catálogo de modalidades' },
      ];
    },
    equipos: [
      eq({ id: 'modulo', nombre: 'Módulo de síntesis (dentro de la celda)', forma: 'robot', componentes: ['fpgaMcu', 'flash', 'mosfetBipolar', 'ledFibra'], bitsSensibles_Mbit: 16, servicioRF: 'wifi5', requiereRF: false, dx_m: -1.6, dy_m: -0.9, z_m: 1.2, tam_m: [0.5, 0.4, 0.4], ubicacion: 'sala', dentroDe: 'sintesis', nota: 'a ≈ 0.3 m del vial de producto' }),
      eq({ id: 'camaraCelda', nombre: 'Cámara dentro de la celda', forma: 'camara', componentes: ['sensorImagen', 'fpgaMcu'], bitsSensibles_Mbit: 16, servicioRF: 'wifi5', requiereRF: false, dx_m: -1.2, dy_m: -1.2, z_m: 1.5, tam_m: [0.06, 0.06, 0.1], ubicacion: 'sala', dentroDe: 'sintesis' }),
      eq({ id: 'robot', nombre: 'Robot / brazo del dispensador', forma: 'robot', componentes: ['fpgaMcu', 'flash', 'mosfetBipolar', 'ledFibra'], bitsSensibles_Mbit: 32, servicioRF: 'wifi5', requiereRF: false, dx_m: 0.4, dy_m: -1.05, z_m: 1.15, tam_m: [0.3, 0.3, 0.3], ubicacion: 'sala', dentroDe: 'dispensador', nota: 'dentro del blindaje, a ≈ 0.15 m del vial' }),
      eq({ id: 'activimetro', nombre: 'Electrómetro del activímetro', forma: 'activimetro', componentes: ['fpgaMcu', 'mosfetBipolar', 'lcd', 'flash'], bitsSensibles_Mbit: 4, servicioRF: 'wifi5', requiereRF: false, dx_m: 1.9, dy_m: -1.2, z_m: 1.0, tam_m: [0.3, 0.12, 0.25], ubicacion: 'sala' }),
      PC(-0.6, -0.5, { nombre: 'PC de la celda / dispensador' }),
      eq({ id: 'presion', nombre: 'Sensor de presión diferencial de la celda', forma: 'sensor', componentes: ['fpgaMcu', 'mosfetBipolar', 'flash'], bitsSensibles_Mbit: 1, servicioRF: 'wifi5', requiereRF: false, dx_m: -2.3, dy_m: -1.2, z_m: 1.8, tam_m: [0.1, 0.1, 0.05], ubicacion: 'sala' }),
      CAMARA(2.2, 1.6), UPS(2.2, 1.8), TELEFONO(-2.2, 1.6), AP_PASILLO,
    ],
    ejemplo: { ancho_m: 5, largo_m: 4, capas: [{ materialCode: 'CONCRETE235', thickness_mm: 200 }], descripcion: 'cuarto caliente de 5 × 4 m con 200 mm de concreto, celda de síntesis y dispensador' },
    tg203: false, vidaUtil_anios: 10,
  },

  ct: {
    id: 'ct', nombre: 'Tomógrafo (CT)', modalidad: 'ct-body', modalidadesPlano: ['ct-body', 'ct-head'],
    zRef_m: 1.0, etiquetaRef: 'Isocentro del gantry',
    espectro: 'Dispersión de rayos X de 120 kVp (≈ 55 keV efectiva): Si/aire ≈ 5 (el silicio absorbe más que el aire a baja energía)', neutrones: 'No', activacion: 'No',
    carga: [
      campo('pacientes', 'Pacientes/año', 9000, 'OE', undefined, 500),
      campo('DLP_cuerpo', 'DLP cuerpo (mGy·cm)', 550, 'norma', REFERENCIAS_SALAS.ncrp147, 50),
      campo('DLP_cabeza', 'DLP cabeza (mGy·cm)', 1200, 'norma', REFERENCIAS_SALAS.ncrp147, 50),
      campo('fCabeza', 'Fracción de estudios de cabeza', 0.3, 'OE', undefined, 0.05),
      campo('k_cuerpo', 'κ cuerpo (cm⁻¹)', 3e-4, 'norma', REFERENCIAS_SALAS.ncrp147, 1e-5),
      campo('k_cabeza', 'κ cabeza (cm⁻¹)', 9e-5, 'norma', REFERENCIAS_SALAS.ncrp147, 1e-5),
    ],
    fuentes: (c) => {
      const porPac = (1 - c.fCabeza) * c.k_cuerpo * c.DLP_cuerpo + c.fCabeza * c.k_cabeza * c.DLP_cabeza; // mGy a 1 m
      return [{ id: 'ct', nombre: 'Dispersión del CT', espectro: '≈ 55 keV efectiva', E_keV: 55, dx_m: 0, dy_m: 0, z_m: 1.0, K1m_Gy_anio: (porPac * c.pacientes) / 1000, porEvento1m_uGy: porPac * 1000, siSobreAire: siSobreAire(55), hvlPb_mm: 0.3, evidencia: 'norma', ref: REFERENCIAS_SALAS.ncrp147 }];
    },
    equipos: [INYECTOR_CONTRASTE(1.0, 0.8), MONITOR(-1.2, -0.8), BOMBA(-1.0, 0.8), CAMARA(2.6, -2.1), TELEFONO(2.6, 2.0), UPS(-2.6, 2.0), SENSOR(-2.6, -2.0), PC(0, 3.5, { ubicacion: 'fuera', nombre: 'Consola del CT' }), AP_PASILLO],
    ejemplo: { ancho_m: 6, largo_m: 5, capas: [{ materialCode: 'BRICK', thickness_mm: 150 }, { materialCode: 'PB', thickness_mm: 2 }], descripcion: 'sala de 6 × 5 m con ladrillo de 150 mm y 2 mm de plomo' },
    tg203: true, vidaUtil_anios: 10,
  },

  arcoC: {
    id: 'arcoC', nombre: 'Arco en C / hemodinamia / fluoroscopia', modalidad: 'fluoro-routine', modalidadesPlano: ['fluoro-routine', 'fluoro-gi'],
    zRef_m: 1.0, etiquetaRef: 'Paciente en la mesa',
    espectro: 'Dispersión de fluoroscopia (70–120 kVp, ≈ 55 keV efectiva): Si/aire ≈ 5', neutrones: 'No', activacion: 'No',
    carga: [
      campo('procedimientos', 'Procedimientos/año', 1500, 'OE', undefined, 100),
      campo('KAP', 'KAP por procedimiento (Gy·cm²)', 50, 'OE', undefined, 5),
      campo('coef', 'Dispersión a 1 m (µGy por Gy·cm²)', 5, 'OE', 'orden de magnitud; CALIBRAR con la cámara de ionización', 0.5),
      campo('minFluoro', 'Minutos de fluoroscopia por procedimiento', 15, 'OE', undefined, 1),
    ],
    fuentes: (c) => {
      const K = (c.procedimientos * c.KAP * c.coef) / 1e6;
      const horas = (c.procedimientos * c.minFluoro) / 60;
      return [{ id: 'dispersion', nombre: 'Dispersión del paciente', espectro: '≈ 55 keV efectiva', E_keV: 55, dx_m: 0, dy_m: 0, z_m: 1.0, K1m_Gy_anio: K, tasa1m_uGy_h: horas > 0 ? (K * 1e6) / horas : 0, porEvento1m_uGy: c.KAP * c.coef, siSobreAire: siSobreAire(55), hvlPb_mm: 0.25, evidencia: 'OE', ref: 'calibrar con la cámara de ionización (integrado por procedimiento)' }];
    },
    equipos: [
      MONITOR(0.9, -0.9, { id: 'pantallas', nombre: 'Pantallas suspendidas', componentes: ['lcd', 'fpgaMcu', 'flash', 'mosfetBipolar'], servicioRF: 'wifi5', requiereRF: false, z_m: 1.8 }),
      INYECTOR_CONTRASTE(1.1, 0.7), MONITOR(-1.2, -0.9, { id: 'poligrafo', nombre: 'Polígrafo / monitor hemodinámico' }), BOMBA(-1.0, 0.8),
      eq({ id: 'ivus', nombre: 'Consola de ultrasonido / IVUS', forma: 'pc', componentes: ['memoriaVolatil', 'fpgaMcu', 'flash', 'lcd', 'mosfetBipolar'], bitsSensibles_Mbit: 660, servicioRF: 'wifi5', requiereRF: false, dx_m: -1.8, dy_m: 1.5, z_m: 1.0, tam_m: [0.5, 1.3, 0.6], ubicacion: 'sala' }),
      CAMARA(3.1, -2.6), TELEFONO(3.1, 2.6), SENSOR(-3.1, -2.6), PC(0, 4.0, { ubicacion: 'fuera', nombre: 'Consola de control' }), AP_PASILLO,
    ],
    ejemplo: { ancho_m: 7, largo_m: 6, capas: [{ materialCode: 'BRICK', thickness_mm: 150 }, { materialCode: 'PB', thickness_mm: 2 }], descripcion: 'sala de 7 × 6 m con ladrillo de 150 mm y 2 mm de plomo' },
    tg203: true, vidaUtil_anios: 10,
  },

  hdr: {
    id: 'hdr', nombre: 'Braquiterapia HDR (Ir-192)', modalidad: 'hdr-192ir', modalidadesPlano: ['hdr-192ir'],
    zRef_m: 1.0, etiquetaRef: 'Paciente (aplicador)',
    espectro: 'γ de Ir-192 (≈ 0.38 MeV media); fuente de ≈ 370 GBq que se cambia cada 3 meses', neutrones: 'No', activacion: 'No',
    carga: [
      campo('A_GBq', 'Actividad al recambio (GBq)', 370, 'fabricante', undefined, 10),
      campo('recambio_d', 'Días entre recambios', 90, 'OE', undefined, 10),
      campo('horasHaz', 'Horas/año con la fuente fuera', 100, 'OE', '≈ 600 fracciones × 10 min', 10),
    ],
    fuentes: (c) => {
      const l = Math.LN2 / T12_IR192_D;
      const media = (1 - Math.exp(-l * c.recambio_d)) / (l * c.recambio_d);
      const tasa = gammaModalidad('hdr-192ir') * c.A_GBq * 1000;
      return [{ id: 'fuente', nombre: 'Fuente de Ir-192 fuera de su contenedor', espectro: '≈ 380 keV', E_keV: 380, dx_m: 0, dy_m: 0, z_m: 1.0, K1m_Gy_anio: tasa * media * c.horasHaz * 1e-6, tasa1m_uGy_h: tasa * media, siSobreAire: siSobreAire(380), hvlPb_mm: 3, evidencia: 'OE', ref: `Γ del catálogo; ${REFERENCIAS_SALAS.smithStabin} (plomo)` }];
    },
    equipos: [
      eq({ id: 'afterloader', nombre: 'Equipo de carga diferida (electrónica)', forma: 'robot', componentes: ['fpgaMcu', 'flash', 'mosfetBipolar', 'ledFibra'], bitsSensibles_Mbit: 64, servicioRF: 'wifi5', requiereRF: false, dx_m: 1.0, dy_m: 0.4, z_m: 0.9, tam_m: [0.5, 1.0, 0.5], ubicacion: 'sala', nota: 'diseñado por el fabricante; vigilar sus sensores ópticos' }),
      eq({ id: 'us', nombre: 'Ultrasonido (próstata / ginecología)', forma: 'pc', componentes: ['memoriaVolatil', 'fpgaMcu', 'flash', 'lcd', 'mosfetBipolar'], bitsSensibles_Mbit: 660, servicioRF: 'wifi5', requiereRF: false, dx_m: -1.2, dy_m: -0.8, z_m: 1.0, tam_m: [0.5, 1.3, 0.6], ubicacion: 'sala' }),
      MONITOR(-1.0, 0.8), BOMBA(-0.8, 1.0, { id: 'anestesia', nombre: 'Máquina de anestesia / bomba' }), CAMARA(2.1, -2.1), TELEFONO(2.1, 2.1), SENSOR(-2.1, -2.1),
      PC(0, 3.5, { ubicacion: 'fuera', nombre: 'Consola de la carga diferida' }), AP_PASILLO,
    ],
    ejemplo: { ancho_m: 5, largo_m: 5, capas: [{ materialCode: 'CONCRETE235', thickness_mm: 500 }], descripcion: 'sala de 5 × 5 m con 0.5 m de concreto' },
    tg203: true, vidaUtil_anios: 10,
  },

  rx: {
    id: 'rx', nombre: 'Rayos X convencional', modalidad: 'rad-abdomen', modalidadesPlano: ['rad-chest', 'rad-abdomen', 'rad-extremity'],
    zRef_m: 1.0, etiquetaRef: 'Paciente (mesa / bucky)',
    espectro: 'Dispersión y fuga de 60–125 kVp (≈ 50 keV efectiva): Si/aire ≈ 6', neutrones: 'No', activacion: 'No',
    carga: [
      campo('pacientes', 'Pacientes/año', 12000, 'OE', undefined, 500),
      campo('Ksec_mGy', 'Kerma secundario a 1 m (mGy/paciente)', 0.034, 'OE', 'orden de NCRP 147 (sala de radiografía, todas las barreras); calibrar', 0.005),
    ],
    fuentes: (c) => [{ id: 'secundaria', nombre: 'Radiación secundaria (dispersión + fuga)', espectro: '≈ 50 keV efectiva', E_keV: 50, dx_m: 0, dy_m: 0, z_m: 1.0, K1m_Gy_anio: (c.Ksec_mGy * c.pacientes) / 1000, porEvento1m_uGy: c.Ksec_mGy * 1000, siSobreAire: siSobreAire(50), hvlPb_mm: 0.2, evidencia: 'OE', ref: 'NCRP 147 (orden de magnitud); calibrar con la cámara de ionización' }],
    equipos: [
      eq({ id: 'dr', nombre: 'Detector DR inalámbrico (panel plano)', forma: 'detector', componentes: ['sensorImagen', 'fpgaMcu', 'flash', 'bateria'], bitsSensibles_Mbit: 16, servicioRF: 'wifi5', requiereRF: true, dx_m: 2.0, dy_m: -1.5, z_m: 1.2, tam_m: [0.43, 0.43, 0.02], ubicacion: 'sala', nota: 'en su cargador entre estudios; el haz primario durante la exposición es por diseño (vida útil del fabricante): aquí sólo cuenta la secundaria' }),
      CAMARA(2.1, -1.6), TELEFONO(2.1, 1.6), UPS(-2.1, 1.6), PC(0, 3.0, { ubicacion: 'fuera', nombre: 'Consola de rayos X' }), AP_PASILLO,
    ],
    ejemplo: { ancho_m: 5, largo_m: 4, capas: [{ materialCode: 'BRICK', thickness_mm: 150 }, { materialCode: 'PB', thickness_mm: 1.5 }], descripcion: 'sala de 5 × 4 m con ladrillo de 150 mm y 1.5 mm de plomo' },
    tg203: false, vidaUtil_anios: 10,
  },

  mamografia: {
    id: 'mamografia', nombre: 'Mastografía', modalidad: 'mammo-cc', modalidadesPlano: ['mammo-cc', 'mammo-mlo'],
    zRef_m: 1.2, etiquetaRef: 'Mama (compresor)',
    espectro: 'Dispersión de 25–35 kVp (≈ 20 keV efectiva): Si/aire ≈ 7.5, pero kerma muy bajo', neutrones: 'No', activacion: 'No',
    carga: [
      campo('pacientes', 'Pacientes/año', 8000, 'OE', undefined, 500),
      campo('Ksec_mGy', 'Kerma secundario a 1 m (mGy/paciente)', 0.02, 'OE', 'orden de magnitud; calibrar con la cámara de ionización', 0.005),
    ],
    fuentes: (c) => [{ id: 'secundaria', nombre: 'Radiación secundaria', espectro: '≈ 20 keV efectiva', E_keV: 20, dx_m: 0, dy_m: 0, z_m: 1.2, K1m_Gy_anio: (c.Ksec_mGy * c.pacientes) / 1000, porEvento1m_uGy: c.Ksec_mGy * 1000, siSobreAire: siSobreAire(20), hvlPb_mm: 0.03, evidencia: 'OE', ref: 'calibrar con la cámara de ionización' }],
    equipos: [
      PC(1.4, -0.6, { nombre: 'Estación de adquisición (tras la mampara)', blindajePropio_mmPb: 0.5, nota: 'mampara de 0.5 mm Pb equivalente' }), CAMARA(1.6, -1.1), TELEFONO(-1.6, 1.1), UPS(1.6, 1.1), AP_PASILLO,
    ],
    ejemplo: { ancho_m: 4, largo_m: 3, capas: [{ materialCode: 'GYPSUM', thickness_mm: 120 }], descripcion: 'sala de 4 × 3 m con muros de tablaroca de 120 mm' },
    tg203: false, vidaUtil_anios: 10,
  },
};

export const NOMBRES_SALA: Readonly<Record<TipoSala, string>> = {
  i131: 'Cuarto de I-131 (hospitalización)',
  ...Object.fromEntries(Object.values(SALAS).map((s) => [s.id, s.nombre])) as Record<Exclude<TipoSala, 'i131'>, string>,
};
export const ORDEN_SALAS: readonly TipoSala[] = ['linac', 'ciclotron', 'gammaKnife', 'spect', 'petct', 'i131', 'inyeccion', 'radiofarmacia', 'ct', 'arcoC', 'hdr', 'rx', 'mamografia'];

export function cargaPorOmision(s: DefSala): Record<string, number> {
  return Object.fromEntries(s.carga.map((c) => [c.clave, c.valor]));
}

// ───────────────────────────── Geometría de ejemplo ─────────────────────────────

export const ESCALA_EJEMPLO_SALA_M_PX = 0.02;

/** Sala SINTÉTICA de ejemplo (no es de ningún cliente): rectángulo con origen en (100, 100) px y pasillo al sur. */
export function ejemploSala(tipo: Exclude<TipoSala, 'i131'>): { nombre: string; barreras: Barrier[]; referencia: { x: number; y: number }; sources: RadiationSource[] } {
  const s = SALAS[tipo];
  const e = s.ejemplo;
  const w = e.ancho_m / ESCALA_EJEMPLO_SALA_M_PX, l = e.largo_m / ESCALA_EJEMPLO_SALA_M_PX;
  const x0 = 100, y0 = 100, x1 = x0 + w, y1 = y0 + l;
  const muros: [string, string, number, number, number, number][] = [
    ['oeste', 'muro oeste', x0, y0, x0, y1], ['norte', 'muro norte', x0, y0, x1, y0],
    ['sur', 'muro sur (pasillo)', x0, y1, x1, y1], ['este', 'muro este', x1, y0, x1, y1],
  ];
  const barreras: Barrier[] = muros.map(([id, nombre, ax, ay, bx, by]) => ({
    id: `${tipo}-${id}`, name: `${s.nombre} — ${nombre}`, x1: ax, y1: ay, x2: bx, y2: by,
    barrierType: s.modalidad.startsWith('linac') || tipo === 'gammaKnife' || tipo === 'hdr' ? 'secondary' : tipo === 'ciclotron' ? 'secondary' : 'nuclear',
    useFactor: 1, occupancyFactor: 1, designGoal_mSv_per_wk: NCRP_DESIGN_GOALS.public,
    materialCode: e.capas[e.capas.length - 1].materialCode, shieldingLayers: e.capas.map((c) => ({ ...c })), structuralElement: 'wall',
  } as Barrier));
  const referencia = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
  const m = MODALITIES.find((x) => x.id === s.modalidad);
  const sources: RadiationSource[] = m ? [{
    id: `ejemplo-${tipo}`, name: s.nombre, x: referencia.x, y: referencia.y, modality: m,
    workloadValue: 1, workloadUnit: m.unit, isocenterHeight_m: s.zRef_m, useFactor: 1,
  } as RadiationSource] : [];
  return { nombre: `${s.nombre} (ejemplo sintético: ${e.descripcion})`, barreras, referencia, sources };
}

/** Superficie interior (m²) de la huella con el techo dado, para el término de sala de neutrones. */
export function superficieInterior_m2(ancho_m: number, largo_m: number, techo_m: number): number {
  return 2 * (ancho_m * largo_m + ancho_m * techo_m + largo_m * techo_m);
}

// ───────────────────────────── Transmisión: gamma (motor) y neutrones ─────────────────────────────

/** Fuente sintética de la modalidad de la sala en (x, y) px, para pedir al motor la transmisión de los muros. */
export function fuenteModalidad(modalidadId: string, x: number, y: number): RadiationSource {
  const m = MODALITIES.find((q) => q.id === modalidadId);
  if (!m) throw new Error(`Modalidad ${modalidadId} no encontrada`);
  return { id: `efx-${modalidadId}`, name: m.name, x, y, modality: m, workloadValue: 1, workloadUnit: m.unit, nuclearActivity_GBq: 1, isocenterHeight_m: m.isocenterHeightDefault_m, useFactor: 1 } as RadiationSource;
}

export function transmisionMuros(barreras: Barrier[], modalidadId: string, desde: { x: number; y: number }, hasta: { x: number; y: number }, esc: number): number {
  if (!barreras.length) return 1;
  const d = dosisEnPunto([fuenteModalidad(modalidadId, desde.x, desde.y)], hasta.x, hasta.y, esc, { barriers: barreras });
  if (!(d.kermaSinBlindaje_mSv_semana > 0)) return 1;
  const t = d.kerma_mSv_semana / d.kermaSinBlindaje_mSv_semana;
  return Number.isFinite(t) ? Math.max(0, Math.min(1, t)) : 1;
}

/** Capa décimo-reductora para neutrones rápidos (mm), orden de NCRP 151 / IAEA SRS-47; el plomo casi no los frena. */
export const TVL_NEUTRONES_MM: Readonly<Record<string, number>> = { concreto: 250, ladrillo: 300, yeso: 400, madera: 300 };

interface ParedCapas { x1: number; y1: number; x2: number; y2: number; barrera: { capas: readonly { material: string; espesor_mm: number }[] } }

function cruza(a: { x: number; y: number }, b: { x: number; y: number }, w: ParedCapas): boolean {
  const d = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) => (qx - px) * (ry - py) - (qy - py) * (rx - px);
  const d1 = d(w.x1, w.y1, w.x2, w.y2, a.x, a.y), d2 = d(w.x1, w.y1, w.x2, w.y2, b.x, b.y);
  const d3 = d(a.x, a.y, b.x, b.y, w.x1, w.y1), d4 = d(a.x, a.y, b.x, b.y, w.x2, w.y2);
  return d1 * d2 < 0 && d3 * d4 < 0;
}

/** Muros que cruza la recta a→b y transmisión de neutrones rápidos por sus capas (10^(−Σ t/TVL)). */
export function transmisionNeutrones(paredes: readonly ParedCapas[], a: { x: number; y: number }, b: { x: number; y: number }): { T: number; muros: number } {
  let log = 0, muros = 0;
  for (const w of paredes) {
    if (!cruza(a, b, w)) continue;
    muros++;
    for (const c of w.barrera.capas) { const tvl = TVL_NEUTRONES_MM[c.material]; if (tvl) log -= c.espesor_mm / tvl; }
  }
  return { T: 10 ** log, muros };
}

// ───────────────────────────── Evaluación ─────────────────────────────

const ORDEN_SEM: Readonly<Record<Semaforo, number>> = { verde: 0, ambar: 1, rojo: 2 };
export const peorSemaforo = (...s: Semaforo[]): Semaforo => s.reduce((a, b) => (ORDEN_SEM[b] > ORDEN_SEM[a] ? b : a), 'verde' as Semaforo);
const porFraccion = (f: number): Semaforo => (f >= 1 ? 'rojo' : f >= 0.1 ? 'ambar' : 'verde');

/** SEU/año: verde < 0.1 (uno cada 10 años), ámbar 0.1–10, rojo ≥ 10 (opinión de expertos). */
export const UMBRALES_SEU_ANIO = { ambar: 0.1, rojo: 10 } as const;
/** Fluencia natural a nivel del mar (> 10 MeV), JESD89B: ≈ 13 n/cm²/h. */
export const FONDO_NEUTRONES_N_CM2_ANIO = 13 * 24 * 365;

export interface EvaluacionSala {
  limitanteTID: UmbralSala;
  dosisVida_Gy: number;
  fraccionTID: number;
  semTID: Semaforo;
  aniosHastaInicio: number;
  limitanteNIEL: UmbralSala | null;
  fluenciaVida_eq: number;
  fraccionNIEL: number;
  semNIEL: Semaforo;
  seu_anio: number;
  semSEU: Semaforo;
  /** Semáforo de la radiación (peor de TID, NIEL y SEU). */
  semRadiacion: Semaforo;
}

export function evaluarSala(componentes: readonly ClaseSala[], dosisAnual_Gy: number, fluenciaAnual_n: number, fluenciaAnualEq_n: number, bits_Mbit: number, vida_anios: number): EvaluacionSala {
  if (!componentes.length) throw new Error('Equipo sin componentes');
  const us = componentes.map((c) => UMBRALES_SALAS[c]);
  const limTID = us.reduce((a, b) => (b.inicio_Gy < a.inicio_Gy ? b : a));
  const dosisVida = dosisAnual_Gy * vida_anios;
  const fTID = dosisVida / limTID.inicio_Gy;
  const conNIEL = us.filter((u) => Number.isFinite(u.inicioNIEL_n_cm2));
  const limNIEL = conNIEL.length ? conNIEL.reduce((a, b) => (b.inicioNIEL_n_cm2 < a.inicioNIEL_n_cm2 ? b : a)) : null;
  const fluVida = fluenciaAnualEq_n * vida_anios;
  const fNIEL = limNIEL ? fluVida / limNIEL.inicioNIEL_n_cm2 : 0;
  const sigma = Math.max(0, ...us.map((u) => u.sigmaSEU_cm2_Mbit));
  const seu = fluenciaAnual_n * sigma * bits_Mbit;
  const semSEU: Semaforo = seu >= UMBRALES_SEU_ANIO.rojo ? 'rojo' : seu >= UMBRALES_SEU_ANIO.ambar ? 'ambar' : 'verde';
  const semTID = porFraccion(fTID), semNIEL = porFraccion(fNIEL);
  return {
    limitanteTID: limTID, dosisVida_Gy: dosisVida, fraccionTID: fTID, semTID,
    aniosHastaInicio: dosisAnual_Gy > 0 ? limTID.inicio_Gy / dosisAnual_Gy : Number.POSITIVE_INFINITY,
    limitanteNIEL: limNIEL, fluenciaVida_eq: fluVida, fraccionNIEL: fNIEL, semNIEL,
    seu_anio: seu, semSEU, semRadiacion: peorSemaforo(semTID, semNIEL, semSEU),
  };
}

/**
 * Semáforo combinado dosis + señal: la radiación manda; si el equipo depende de la red inalámbrica y no tiene servicio,
 * sube un nivel (verde → ámbar, ámbar → rojo): un equipo que se degrada y además no reporta es una falla silenciosa.
 */
export function semaforoCombinado(radiacion: Semaforo, rf: EstadoRF, requiereRF: boolean): Semaforo {
  if (!requiereRF || rf !== 'sin-servicio') return radiacion;
  return radiacion === 'verde' ? 'ambar' : 'rojo';
}

export interface Aporte { fuente: FuenteSala; d_m: number; T_muros: number; T_local: number; dosis_Gy: number; fluencia_n: number; fluenciaEq_n: number }

export interface ResultadoSala {
  equipo: EquipoSala & { x: number; y: number; z: number };
  distancia_m: number;
  transmision: number;
  dosisAnual_Gy: number;
  fluenciaAnual_n: number;
  fluenciaAnualEq_n: number;
  aportes: Aporte[];
  evaluacion: EvaluacionSala;
}

export interface ContextoSala {
  barreras: Barrier[];
  paredes: readonly ParedCapas[];
  referencia: { x: number; y: number };
  esc: number;
  modalidad: string;
  superficie_m2: number;
  vida_anios: number;
  /** Factor de calibración por fuente (cámara de ionización); 1 por omisión. */
  calibracion?: Readonly<Record<string, number>>;
}

/** Posición absoluta (px) de una fuente. */
export const posFuente = (f: FuenteSala, ref: { x: number; y: number }, esc: number) => ({ x: ref.x + f.dx_m / esc, y: ref.y + f.dy_m / esc });

export function aportesEnPunto(fuentes: readonly FuenteSala[], p: { x: number; y: number; z: number }, ctx: ContextoSala, dentroDe?: string, tMurosRef?: number, blindajePropio_mmPb = 0): Aporte[] {
  const S_cm2 = Math.max(1, ctx.superficie_m2) * 1e4;
  return fuentes.map((f) => {
    const q = posFuente(f, ctx.referencia, ctx.esc);
    const d = Math.max(0.1, Math.hypot((p.x - q.x) * ctx.esc, (p.y - q.y) * ctx.esc, p.z - f.z_m));
    const Tm = tMurosRef ?? transmisionMuros(ctx.barreras, ctx.modalidad, q, p, ctx.esc);
    const dentro = dentroDe === f.id;
    const Tp = blindajePropio_mmPb > 0 && Number.isFinite(f.hvlPb_mm) ? 0.5 ** (blindajePropio_mmPb / f.hvlPb_mm) : 1;
    const Tl = (dentro ? 1 : (f.transmisionLocal ?? 1)) * Tp;
    const k = ctx.calibracion?.[f.id] ?? 1;
    const dosis = (f.K1m_Gy_anio * k * f.siSobreAire * Tm * Tl) / (d * d);
    let flu = 0, fluEq = 0;
    if (f.neutrones_anio && f.neutrones_anio > 0) {
      const { T: Tn, muros } = transmisionNeutrones(ctx.paredes, q, p);
      const Tln = dentro ? 1 : (f.transmisionLocalNeutrones ?? 1);
      const N = f.neutrones_anio * Tln;
      const directa = (N * Tn) / (4 * Math.PI * (d * 100) ** 2);
      const sala = muros === 0 ? N / (2 * Math.PI * S_cm2) : 0;
      flu = directa + sala * (5.4 + 1.3);
      fluEq = directa + sala * (0.3 * 5.4 + 0.01 * 1.3);
    }
    return { fuente: f, d_m: d, T_muros: Tm, T_local: Tl, dosis_Gy: dosis, fluencia_n: flu, fluenciaEq_n: fluEq };
  });
}

export function evaluarEquipoSala(eqp: EquipoSala & { x: number; y: number; z: number }, fuentes: readonly FuenteSala[], ctx: ContextoSala): ResultadoSala {
  const ap = aportesEnPunto(fuentes, eqp, ctx, eqp.dentroDe, undefined, eqp.blindajePropio_mmPb ?? 0);
  const dosis = ap.reduce((a, x) => a + x.dosis_Gy, 0);
  const flu = ap.reduce((a, x) => a + x.fluencia_n, 0);
  const fluEq = ap.reduce((a, x) => a + x.fluenciaEq_n, 0);
  const dom = ap.reduce((a, b) => (b.dosis_Gy > a.dosis_Gy ? b : a), ap[0]);
  return {
    equipo: eqp,
    distancia_m: dom ? dom.d_m : Math.hypot((eqp.x - ctx.referencia.x) * ctx.esc, (eqp.y - ctx.referencia.y) * ctx.esc),
    transmision: dom ? dom.T_muros * dom.T_local : 1,
    dosisAnual_Gy: dosis, fluenciaAnual_n: flu, fluenciaAnualEq_n: fluEq, aportes: ap,
    evaluacion: evaluarSala(eqp.componentes, dosis, flu, fluEq, eqp.bitsSensibles_Mbit, ctx.vida_anios),
  };
}

/** Recomendaciones de reubicación y blindaje (texto), a partir del resultado y del estado RF. */
export function recomendaciones(r: ResultadoSala, rf: EstadoRF): string[] {
  const out: string[] = [];
  const ev = r.evaluacion;
  const dom = r.aportes.reduce((a, b) => (b.dosis_Gy > a.dosis_Gy ? b : a), r.aportes[0]);
  if (ev.semTID !== 'verde' && dom) {
    const factor = ev.fraccionTID / 0.05; // llevarlo a ≈ 5 % de la dosis de inicio
    const dNueva = dom.d_m * Math.sqrt(factor);
    const mm = Math.log2(factor) * dom.fuente.hvlPb_mm;
    const lugar = dNueva > 6 ? 'sacarlo de la sala' : `alejarlo a ≥ ${dNueva.toFixed(1)} m`;
    const plomo = Number.isFinite(mm) && mm <= 12 ? ` o ${Math.ceil(mm)} mm de Pb hacia la fuente` : '';
    out.push(`TID: ${lugar}${plomo}.`);
  }
  if (ev.semNIEL !== 'verde') out.push('Neutrones: el plomo no sirve; fuera de la sala o polietileno borado + Cd.');
  if (ev.semSEU !== 'verde') out.push(`SEU ≈ ${ev.seu_anio < 1 ? ev.seu_anio.toFixed(2) : ev.seu_anio.toFixed(0)}/año: ECC, watchdog, reinicio remoto.`);
  if (r.equipo.requiereRF && rf === 'sin-servicio') out.push('Sin señal: AP/gateway dentro (cable o fibra por pasamuros).');
  if (r.equipo.requiereRF && rf === 'marginal') out.push('Señal marginal: medir (protocolo RF).');
  if (!out.length) out.push('Sin acción; verificar al año con la cámara de ionización.');
  return out;
}

// ───────────────────────────── Malla (heat map) ─────────────────────────────

/**
 * Gy(Si)/año en la malla del campo RF. La transmisión de los muros se pide al motor una vez por celda desde el punto de
 * referencia (las fuentes de una sala están a menos de 2 m entre sí); el blindaje local de una fuente se aplica fuera de
 * 0.6 m de ella.
 */
export function calcularCampoSala(malla: MallaRef, fuentes: readonly FuenteSala[], ctx: ContextoSala): { nx: number; ny: number; nz: number; x0: number; y0: number; celda_px: number; alturas_m: number[]; dosis: Float32Array; transmision: Float32Array } {
  const { nx, ny, x0, y0, celda_px } = malla;
  const nz = malla.alturas_m.length;
  const Tm = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    Tm[j * nx + i] = transmisionMuros(ctx.barreras, ctx.modalidad, ctx.referencia, { x: x0 + (i + 0.5) * celda_px, y: y0 + (j + 0.5) * celda_px }, ctx.esc);
  }
  const dosis = new Float32Array(nx * ny * nz);
  const pos = fuentes.map((f) => ({ f, q: posFuente(f, ctx.referencia, ctx.esc), k: ctx.calibracion?.[f.id] ?? 1 }));
  for (let iz = 0; iz < nz; iz++) {
    const z = malla.alturas_m[iz];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const x = x0 + (i + 0.5) * celda_px, y = y0 + (j + 0.5) * celda_px;
      let s = 0;
      for (const { f, q, k } of pos) {
        if (!(f.K1m_Gy_anio > 0)) continue;
        const d = Math.max(0.1, Math.hypot((x - q.x) * ctx.esc, (y - q.y) * ctx.esc, z - f.z_m));
        const tl = d > 0.6 ? (f.transmisionLocal ?? 1) : 1;
        s += (f.K1m_Gy_anio * k * f.siSobreAire * Tm[j * nx + i] * tl) / (d * d);
      }
      dosis[(iz * ny + j) * nx + i] = s;
    }
  }
  return { ...malla, alturas_m: [...malla.alturas_m], nz, dosis, transmision: Tm };
}

// ───────────────────────────── Calibración con la cámara de ionización ─────────────────────────────

export interface MedicionCamara {
  fuenteId: string;
  /** 'tasa' = µGy/h con la fuente/haz activo; 'evento' = µGy integrados por paciente o procedimiento. */
  modo: 'tasa' | 'evento';
  valor_uGy: number;
  d_m: number;
}

/**
 * Factor de calibración k = medido / modelado a la distancia de la medición, sin blindaje entre la fuente y la cámara
 * (medir dentro de la sala, con la cámara de ionización calibrada del sitio y su factor de calibración aplicado).
 */
export function factorCalibracion(f: FuenteSala, m: MedicionCamara): number | null {
  const ref = m.modo === 'tasa' ? f.tasa1m_uGy_h : f.porEvento1m_uGy;
  if (!(ref && ref > 0) || !(m.valor_uGy > 0) || !(m.d_m > 0)) return null;
  const modelado = (ref * (f.transmisionLocal ?? 1)) / (m.d_m * m.d_m);
  return m.valor_uGy / modelado;
}

// ───────────────────────────── CURIE / inventario (agregados k ≥ 5) ─────────────────────────────

/** Esquema del archivo de carga que exporta CURIE o el inventario de fuentes (sólo agregados; nada por paciente). */
export const ESQUEMA_CARGA = 'gamma.carga-sala.v1';

export interface ArchivoCarga {
  esquema: typeof ESQUEMA_CARGA;
  origen: 'CURIE' | 'inventario' | string;
  sitio?: string;
  sala?: TipoSala;
  periodo?: string;
  /** Número de pacientes del agregado (debe ser ≥ 5). */
  n?: number;
  /** Claves de la carga de la sala (las mismas de `SALAS[sala].carga`). */
  carga?: Record<string, number>;
  fuentesSelladas?: { nuclido: string; actividad_GBq: number; fecha_ref: string }[];
}

const CLAVES_PROHIBIDAS = /^(nombre|apellido|curp|rfc|nss|expediente|paciente(_id)?|fecha_?nac(imiento)?|telefono|correo|email|domicilio|direccion)$/i;

function clavesProhibidas(o: unknown, ruta = ''): string[] {
  if (!o || typeof o !== 'object') return [];
  const out: string[] = [];
  for (const [k, v] of Object.entries(o as Record<string, unknown>)) {
    if (CLAVES_PROHIBIDAS.test(k)) out.push(`${ruta}${k}`);
    out.push(...clavesProhibidas(v, `${ruta}${k}.`));
  }
  return out;
}

export interface ResultadoImportacion { sala: TipoSala | null; carga: Record<string, number>; avisos: string[]; errores: string[] }

/**
 * Importa la carga de trabajo de CURIE o del inventario (regla canónica: cada dato en su app y compartido; fuera de la PC
 * sólo agregados con k ≥ 5). Rechaza cualquier campo que identifique a un paciente y agregados con n < 5.
 */
export function importarCarga(texto: string, salaActual: TipoSala, hoy = new Date()): ResultadoImportacion {
  const res: ResultadoImportacion = { sala: null, carga: {}, avisos: [], errores: [] };
  let j: ArchivoCarga;
  try { j = JSON.parse(texto) as ArchivoCarga; } catch { res.errores.push('No es JSON válido'); return res; }
  if (j.esquema !== ESQUEMA_CARGA) { res.errores.push(`Esquema desconocido (se espera ${ESQUEMA_CARGA})`); return res; }
  const prohibidas = clavesProhibidas(j);
  if (prohibidas.length) { res.errores.push(`El archivo trae datos que identifican a un paciente (${prohibidas.join(', ')}): sólo se aceptan agregados`); return res; }
  if (j.n !== undefined && !(j.n >= 5)) { res.errores.push(`Agregado con n = ${j.n} < 5: no se acepta fuera de la PC local (k ≥ 5)`); return res; }
  const sala = j.sala ?? salaActual;
  res.sala = sala;
  if (sala === 'i131') {
    for (const [k, v] of Object.entries(j.carga ?? {})) if (Number.isFinite(v)) res.carga[k] = v;
    return res;
  }
  const def = SALAS[sala];
  if (!def) { res.errores.push(`Sala desconocida: ${String(sala)}`); return res; }
  const validas = new Set(def.carga.map((c) => c.clave));
  for (const [k, v] of Object.entries(j.carga ?? {})) {
    if (!validas.has(k)) { res.avisos.push(`«${k}» no es un campo de ${def.nombre}; se ignora`); continue; }
    if (!Number.isFinite(v) || v < 0) { res.avisos.push(`«${k}» inválido; se ignora`); continue; }
    res.carga[k] = v;
  }
  for (const f of j.fuentesSelladas ?? []) {
    const ms = Date.parse(f.fecha_ref);
    if (!Number.isFinite(ms) || !(f.actividad_GBq > 0)) { res.avisos.push(`Fuente sellada ${f.nuclido}: fecha o actividad inválida`); continue; }
    const dias = Math.max(0, (hoy.getTime() - ms) / 86400000);
    if (/ir-?192/i.test(f.nuclido) && sala === 'hdr') {
      res.carga.A_GBq = +(f.actividad_GBq * Math.exp(-Math.LN2 * dias / T12_IR192_D)).toFixed(1);
      res.avisos.push(`Ir-192 del inventario: ${res.carga.A_GBq} GBq hoy (${dias.toFixed(0)} d desde la referencia)`);
    } else res.avisos.push(`Fuente sellada ${f.nuclido} (${f.actividad_GBq} GBq): registrada; esta sala no la usa en el cálculo`);
  }
  return res;
}
