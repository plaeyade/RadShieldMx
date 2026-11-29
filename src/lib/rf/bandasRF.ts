/**
 * Mapa RF 3D multi-señal — catálogo de servicios y bandas (bandera VITE_MAPA_RF_3D, apagada por omisión).
 * Documentación y fuentes: docs/MAPA-RF-3D.md.
 *
 * Cada servicio es una «capa» del mapa: una frecuencia representativa (la del enlace que importa: bajada para
 * celular y TV, la del canal para Wi-Fi/BLE/WMTS), el tipo de emisor y los umbrales de cobertura.
 *
 *  - Emisor interior (AP Wi-Fi, gateway BLE, antena receptora WMTS, antena de DAS): punto (x, y, z) con PIRE.
 *    Por reciprocidad, el mapa del enlace gateway → punto es el mismo que el del dispositivo del paciente → gateway.
 *  - Emisor exterior (radiobase celular, torre de TV): onda que llega de un azimut y una elevación, con el nivel que
 *    habría en la fachada sin el edificio. Dentro sólo restan las paredes y losas que cruza el rayo.
 *
 * Los umbrales son convenciones de diseño de la industria (no normas): se muestran en el diálogo y son editables.
 * Las asignaciones de espectro en México se verifican en el Cuadro Nacional de Atribución de Frecuencias (CNAF) del
 * IFT; las WMTS son una figura de la FCC (47 CFR Parte 95, subparte H) sin equivalente explícito en el CNAF.
 */
import { MATERIALES_RF, perdidaBarreraRF, TOPE_FUGA_CONDUCTOR_DB, type CapaRF } from './materialesRF';

export type GrupoServicio = 'celular' | 'wifi' | 'ble' | 'wmts' | 'das' | 'tv';
export type TipoEmisor = 'interior' | 'exterior';

export interface ServicioRF {
  id: string;
  grupo: GrupoServicio;
  nombre: string;
  /** Frecuencia representativa del cálculo (MHz). */
  f_MHz: number;
  /** Banda que cubre la capa (MHz), para la leyenda. */
  rango_MHz: readonly [number, number];
  tipoEmisor: TipoEmisor;
  /** Interior: PIRE del emisor por omisión (dBm). */
  pire_dBm?: number;
  /** Exterior: nivel en la fachada sin el edificio (dBm, en la métrica del umbral). */
  nivelFachada_dBm?: number;
  /** Nivel mínimo útil (dBm): por debajo, sin servicio. */
  umbral_dBm: number;
  /** Margen sobre el umbral para «buena» cobertura (dB). */
  margen_dB: number;
  /** Pérdida por el cuerpo cuando el dispositivo lo lleva el paciente (dB); 0 si no aplica. */
  perdidaCuerpo_dB: number;
  /** Qué mide el nivel (RSRP por recurso para celular; potencia del canal para el resto). */
  metrica: string;
  fuente: string;
  nota?: string;
}

const CEL_UMBRAL = { umbral_dBm: -110, margen_dB: 10, metrica: 'RSRP (dBm por recurso)' } as const;
const CEL_FUENTE = 'Bandas 3GPP TS 36.101 / 38.101-1; asignación en México: CNAF del IFT. Umbral RSRP −110/−100 dBm: convención de diseño de la industria.';

export const SERVICIOS_RF: readonly ServicioRF[] = [
  { id: 'lte700', grupo: 'celular', nombre: 'LTE 700 MHz (B28)', f_MHz: 780, rango_MHz: [758, 803], tipoEmisor: 'exterior', nivelFachada_dBm: -75, perdidaCuerpo_dB: 0, ...CEL_UMBRAL, fuente: CEL_FUENTE },
  { id: 'lte850', grupo: 'celular', nombre: 'LTE/3G 850 MHz (B5)', f_MHz: 881, rango_MHz: [869, 894], tipoEmisor: 'exterior', nivelFachada_dBm: -75, perdidaCuerpo_dB: 0, ...CEL_UMBRAL, fuente: CEL_FUENTE },
  { id: 'lte1900', grupo: 'celular', nombre: 'LTE 1900 MHz (B2)', f_MHz: 1960, rango_MHz: [1930, 1990], tipoEmisor: 'exterior', nivelFachada_dBm: -80, perdidaCuerpo_dB: 0, ...CEL_UMBRAL, fuente: CEL_FUENTE },
  { id: 'lteaws', grupo: 'celular', nombre: 'LTE AWS 1700/2100 (B4/B66)', f_MHz: 2140, rango_MHz: [2110, 2200], tipoEmisor: 'exterior', nivelFachada_dBm: -80, perdidaCuerpo_dB: 0, ...CEL_UMBRAL, fuente: CEL_FUENTE },
  { id: 'lte2500', grupo: 'celular', nombre: 'LTE 2.5 GHz (B7/B41)', f_MHz: 2655, rango_MHz: [2496, 2690], tipoEmisor: 'exterior', nivelFachada_dBm: -82, perdidaCuerpo_dB: 0, ...CEL_UMBRAL, fuente: CEL_FUENTE },
  { id: 'nr3500', grupo: 'celular', nombre: '5G NR 3.5 GHz (n78)', f_MHz: 3450, rango_MHz: [3300, 3600], tipoEmisor: 'exterior', nivelFachada_dBm: -85, perdidaCuerpo_dB: 0, ...CEL_UMBRAL, fuente: CEL_FUENTE },
  {
    id: 'wifi24', grupo: 'wifi', nombre: 'Wi-Fi 2.4 GHz', f_MHz: 2437, rango_MHz: [2400, 2483.5], tipoEmisor: 'interior', pire_dBm: 20,
    umbral_dBm: -82, margen_dB: 15, perdidaCuerpo_dB: 0, metrica: 'potencia del canal (dBm)',
    fuente: 'IEEE 802.11-2020 (sensibilidad mínima MCS0 20 MHz: −82 dBm); −67 dBm para voz/telemetría: guías de diseño de fabricantes.',
  },
  {
    id: 'wifi5', grupo: 'wifi', nombre: 'Wi-Fi 5 GHz', f_MHz: 5500, rango_MHz: [5150, 5850], tipoEmisor: 'interior', pire_dBm: 23,
    umbral_dBm: -82, margen_dB: 15, perdidaCuerpo_dB: 0, metrica: 'potencia del canal (dBm)',
    fuente: 'IEEE 802.11-2020; bandas U-NII en México según disposiciones del IFT.',
  },
  {
    id: 'wifi6', grupo: 'wifi', nombre: 'Wi-Fi 6 GHz (6E/7)', f_MHz: 6500, rango_MHz: [5925, 7125], tipoEmisor: 'interior', pire_dBm: 23,
    umbral_dBm: -82, margen_dB: 15, perdidaCuerpo_dB: 0, metrica: 'potencia del canal (dBm)',
    fuente: 'IEEE 802.11ax/be; banda de 6 GHz de uso libre en México (IFT, 2022): verificar la disposición vigente.',
    nota: 'Interior de baja potencia (LPI): PIRE limitada por densidad espectral; 23 dBm ≈ canal de 80 MHz.',
  },
  {
    id: 'ble', grupo: 'ble', nombre: 'BLE 2.4 GHz (telemetría)', f_MHz: 2440, rango_MHz: [2402, 2480], tipoEmisor: 'interior', pire_dBm: 0,
    umbral_dBm: -90, margen_dB: 10, perdidaCuerpo_dB: 10, metrica: 'potencia del canal (dBm)',
    fuente: 'Bluetooth Core 5.x (1M PHY); pérdida por cuerpo IEEE 802.15-08-0434. Mismos supuestos que el Mapa RF v1.',
  },
  {
    id: 'wmts608', grupo: 'wmts', nombre: 'Telemetría médica WMTS 608–614 MHz', f_MHz: 611, rango_MHz: [608, 614], tipoEmisor: 'interior', pire_dBm: 0,
    umbral_dBm: -95, margen_dB: 10, perdidaCuerpo_dB: 6, metrica: 'potencia del canal (dBm)',
    fuente: '47 CFR Parte 95, subparte H (FCC, WMTS): 200 mV/m a 3 m en 608–614 MHz (≈ 11 dBm PIRE máx.).',
    nota: 'En México 608–614 MHz no es WMTS en el CNAF: confirmar con el IFT antes de instalar equipo importado.',
  },
  {
    id: 'wmts14', grupo: 'wmts', nombre: 'Telemetría médica WMTS 1395–1432 MHz', f_MHz: 1413, rango_MHz: [1395, 1432], tipoEmisor: 'interior', pire_dBm: 0,
    umbral_dBm: -95, margen_dB: 10, perdidaCuerpo_dB: 8, metrica: 'potencia del canal (dBm)',
    fuente: '47 CFR Parte 95, subparte H (FCC, WMTS): 1395–1400 y 1427–1432 MHz, 740 mV/m a 3 m (≈ 22 dBm PIRE máx.).',
    nota: 'Sólo 1395–1400 y 1427–1432 MHz son WMTS; 1400–1427 MHz es radioastronomía (sin emisiones).',
  },
  {
    id: 'das', grupo: 'das', nombre: 'Repetidora / DAS interior (celular)', f_MHz: 1960, rango_MHz: [700, 3600], tipoEmisor: 'interior', pire_dBm: 15,
    ...CEL_UMBRAL, perdidaCuerpo_dB: 0,
    fuente: 'Antena de DAS / repetidora interior: 10–20 dBm PIRE por banda y antena (orden típico); la banda se elige en el diálogo.',
    nota: 'Instalar una repetidora celular requiere la autorización del concesionario (IFT).',
  },
  {
    id: 'tvuhf', grupo: 'tv', nombre: 'TV abierta UHF (470–608 MHz)', f_MHz: 539, rango_MHz: [470, 608], tipoEmisor: 'exterior', nivelFachada_dBm: -55,
    umbral_dBm: -84, margen_dB: 10, perdidaCuerpo_dB: 0, metrica: 'potencia del canal de 6 MHz (dBm)',
    fuente: 'TDT en México: canales 14–36 (470–608 MHz) tras la liberación de 600 MHz (IFT); umbral ATSC A/74 ≈ −83/−84 dBm.',
  },
];

export const servicioPorId = (id: string): ServicioRF | undefined => SERVICIOS_RF.find((s) => s.id === id);

/** Bandas celulares que puede repetir el DAS (frecuencia de bajada, MHz). */
export const BANDAS_DAS_MHZ: Readonly<Record<string, number>> = { '700': 780, '850': 881, '1900': 1960, AWS: 2140, '2500': 2655, '3500': 3450 };

/**
 * Rango de frecuencias (GHz) en el que ITU-R P.2040-3 (Tabla 3) ajustó el modelo η' = a·f^b, σ = c·f^d.
 * Fuera de él el cálculo es una extrapolación (se marca en la tabla); los conductores siguen a Schelkunoff a
 * cualquier frecuencia y el agua usa un valor medido a 2.45 GHz.
 */
export const VALIDEZ_P2040_GHZ: Readonly<Record<string, readonly [number, number]>> = {
  concreto: [1, 100], ladrillo: [1, 10], yeso: [1, 100], madera: [0.001, 100], vidrio: [0.1, 100], vidrio_plomado: [0.1, 100],
  agua: [2.45, 2.45], plomo: [0, Infinity], acero: [0, Infinity],
};

export function fueraDeValidez(material: string, f_GHz: number): boolean {
  const r = VALIDEZ_P2040_GHZ[material];
  if (!r) return true;
  if (material === 'agua') return Math.abs(f_GHz - 2.45) > 0.5;
  return f_GHz < r[0] || f_GHz > r[1];
}

/** Muros de referencia de la tabla de atenuación por banda (espesores habituales en medicina nuclear). */
export const MUROS_REFERENCIA: readonly { id: string; nombre: string; capas: CapaRF[] }[] = [
  { id: 'plomo2', nombre: 'Plomo 2 mm (lámina)', capas: [{ material: 'plomo', espesor_mm: 2 }] },
  { id: 'concreto150', nombre: 'Concreto 150 mm', capas: [{ material: 'concreto', espesor_mm: 150 }] },
  { id: 'concreto250', nombre: 'Concreto 250 mm', capas: [{ material: 'concreto', espesor_mm: 250 }] },
  { id: 'vidrio6', nombre: 'Vidrio 6 mm', capas: [{ material: 'vidrio', espesor_mm: 6 }] },
  { id: 'vidrioPb10', nombre: 'Vidrio plomado 10 mm', capas: [{ material: 'vidrio_plomado', espesor_mm: 10 }] },
  { id: 'tablaroca', nombre: 'Tablaroca 12.7 mm', capas: [{ material: 'yeso', espesor_mm: 12.7 }] },
  { id: 'tablaroca2', nombre: 'Muro de tablaroca doble (2 × 12.7 mm)', capas: [{ material: 'yeso', espesor_mm: 12.7 }, { material: 'yeso', espesor_mm: 12.7 }] },
];

export interface CeldaTablaBanda { servicio: string; f_MHz: number; perdida_dB: number; limitadaPorFuga: boolean; extrapolado: boolean }

/** Pérdida de penetración (dB) de los muros de referencia en cada servicio. */
export function tablaAtenuacionPorBanda(
  servicios: readonly ServicioRF[] = SERVICIOS_RF, muros = MUROS_REFERENCIA, tope_dB = TOPE_FUGA_CONDUCTOR_DB,
): { muro: string; nombre: string; celdas: CeldaTablaBanda[] }[] {
  return muros.map((m) => ({
    muro: m.id,
    nombre: m.nombre,
    celdas: servicios.map((s) => {
      const f = s.f_MHz / 1000;
      const p = perdidaBarreraRF({ capas: m.capas }, { f_GHz: f, topeFugaConductor_dB: tope_dB });
      return {
        servicio: s.id, f_MHz: s.f_MHz, perdida_dB: p.total_dB, limitadaPorFuga: p.limitadaPorFuga,
        extrapolado: m.capas.some((c) => MATERIALES_RF[c.material]?.clase === 'dielectrico' && fueraDeValidez(c.material, f)),
      };
    }),
  }));
}
