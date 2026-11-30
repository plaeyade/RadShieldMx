/**
 * Estado y cálculo de «Electrónica en el cuarto» (bandera VITE_ELECTRONICA_TID_3D) para el Mapa RF 3D; los
 * componentes visuales están en ElectronicaTID.tsx. Docs: docs/ELECTRONICA-TID-3D.md, docs/BUNKER-REAL-3D.md.
 */
import { useMemo, useState, useSyncExternalStore } from 'react';
import type { Barrier, RadiationSource } from '@/types/radshield';
import { nivelEnPunto, type Campo3D } from '@/lib/rf/campoRF3D';
import { SERVICIOS_RF } from '@/lib/rf/bandasRF';
import {
  COLOR_ESTADO_RF, COLOR_SEMAFORO, EQUIPOS_CUARTO_I131, PARAMETROS_TID_POR_OMISION, barrerasGammaDesdeParedes,
  calcularCampoTID, estadoRF, evaluarEquipo, type CampoTID, type EquipoColocado, type EstadoRF, type ParametrosTID, type ResultadoEquipo,
} from '@/lib/rf/electronicaTID';
import type { EquipoEscena } from '@/lib/rf/escenaRF3D';
import type { ParedRF } from '@/lib/rf/mapaRF';
import {
  AJUSTE_POR_OMISION, detectarFormato, importarMallas, type AjusteModelo, type FormatoBunker, type MallaImportada,
} from '@/lib/medical3D/importarBunkerReal';

// ───────────────────────────── Tema ─────────────────────────────

const suscribirTema = (cb: () => void) => {
  if (typeof MutationObserver === 'undefined' || typeof document === 'undefined') return () => {};
  const o = new MutationObserver(cb);
  o.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  return () => o.disconnect();
};
/** `true` si la app está en modo oscuro (clase `dark` en <html>, como useDarkMode). */
export function useTemaOscuro(): boolean {
  return useSyncExternalStore(suscribirTema, () => document.documentElement.classList.contains('dark'), () => false);
}

// ───────────────────────────── Cálculo ─────────────────────────────

export interface EntradaTID {
  paredes: readonly ParedRF[];
  barrerasPlano: readonly Barrier[];
  esc: number;
  campo: Campo3D | null;
  campos: Record<string, { campo: Campo3D | null }>;
  emisorDe: (servicioId: string) => { x: number; y: number; z_m: number } | null;
  /** Posición por omisión del paciente (px). */
  pacientePorOmision: { x: number; y: number } | null;
}

export function useElectronicaTID(e: EntradaTID) {
  const [params, setParams] = useState<ParametrosTID>(PARAMETROS_TID_POR_OMISION);
  const [soloFisico, setSoloFisico] = useState(false);
  const [pacienteMod, setPacienteMod] = useState<{ x_m: number; y_m: number } | null>(null);
  const [incluirPaciente, setIncluirPaciente] = useState(false);
  const [posMod, setPosMod] = useState<Record<string, { x_m: number; y_m: number; z_m: number }>>({});
  const p = useMemo(() => ({ ...params, t12Biologico_h: soloFisico ? Infinity : params.t12Biologico_h }), [params, soloFisico]);

  const barreras = useMemo(() => barrerasGammaDesdeParedes(e.paredes, e.barrerasPlano), [e.paredes, e.barrerasPlano]);
  const paciente = useMemo(() => {
    if (pacienteMod) return { x: pacienteMod.x_m / e.esc, y: pacienteMod.y_m / e.esc };
    return e.pacientePorOmision;
  }, [pacienteMod, e.pacientePorOmision, e.esc]);

  const equipos: EquipoColocado[] = useMemo(() => {
    if (!paciente) return [];
    return EQUIPOS_CUARTO_I131.filter((q) => incluirPaciente || q.ubicacion !== 'paciente').map((q) => {
      const m = posMod[q.id];
      if (m) return { ...q, x: m.x_m / e.esc, y: m.y_m / e.esc, z: m.z_m };
      const em = q.enEmisorDe ? e.emisorDe(q.enEmisorDe) : null;
      if (em) return { ...q, x: em.x + q.dx_m / e.esc, y: em.y + q.dy_m / e.esc, z: em.z_m };
      return { ...q, x: paciente.x + q.dx_m / e.esc, y: paciente.y + q.dy_m / e.esc, z: q.z_m };
    });
  }, [paciente, incluirPaciente, posMod, e]);

  const resultados = useMemo(() => {
    if (!paciente) return [];
    return equipos.map((q) => {
      const r = evaluarEquipo(q, barreras, paciente, e.esc, p);
      const s = SERVICIOS_RF.find((x) => x.id === q.servicioRF);
      const c = e.campos[q.servicioRF]?.campo ?? null;
      const nivel = c ? nivelEnPunto(c, q.x * e.esc, q.y * e.esc, q.z) : null;
      const estado: EstadoRF = s ? estadoRF(nivel, c?.umbral_dBm ?? s.umbral_dBm, c?.margen_dB ?? s.margen_dB) : 'sin-capa';
      return { ...r, servicio: s, nivel_dBm: nivel, estadoRF: estado };
    });
  }, [equipos, barreras, paciente, e, p]);

  const campoTID: CampoTID | null = useMemo(() => {
    if (!e.campo || !paciente) return null;
    const c = e.campo;
    return calcularCampoTID({ nx: c.nx, ny: c.ny, x0: c.x0, y0: c.y0, celda_px: c.celda_px, alturas_m: c.alturas_m }, barreras, paciente, e.esc, p);
  }, [e.campo, barreras, paciente, e.esc, p]);

  const equiposEscena: EquipoEscena[] = resultados.map((r) => ({
    id: r.equipo.id, nombre: r.equipo.nombre, forma: r.equipo.forma,
    x_m: r.equipo.x * e.esc, y_m: r.equipo.y * e.esc, z_m: r.equipo.z, tam_m: r.equipo.tam_m,
    color: COLOR_SEMAFORO[r.evaluacion.semaforo], colorRF: COLOR_ESTADO_RF[r.estadoRF],
    etiqueta: `${r.equipo.nombre}\n${fmtGy(r.dosisAnual_Gy)}/año · ${r.nivel_dBm != null && Number.isFinite(r.nivel_dBm) ? `${r.nivel_dBm.toFixed(0)} dBm` : 'sin capa RF'}`,
  }));

  return {
    params, setParams, soloFisico, setSoloFisico, paciente, setPacienteMod, incluirPaciente, setIncluirPaciente, setPosMod,
    p, barreras, resultados, campoTID, equiposEscena,
  };
}

export type EstadoTID = ReturnType<typeof useElectronicaTID>;
export type ResultadoConRF = ResultadoEquipo & { servicio?: (typeof SERVICIOS_RF)[number]; nivel_dBm: number | null; estadoRF: EstadoRF };

export function fmtGy(v: number): string {
  if (!(v > 0)) return '0 Gy';
  if (v >= 1) return `${v.toPrecision(3)} Gy`;
  if (v >= 1e-3) return `${(v * 1e3).toPrecision(3)} mGy`;
  return `${(v * 1e6).toPrecision(3)} µGy`;
}

// ───────────────────────────── Búnker «Esquemático / Real» ─────────────────────────────

export interface ModeloCuartoCargado {
  clave: string; nombre: string; formato: FormatoBunker; archivo?: File; mallas?: MallaImportada[];
}

export function useBunkerReal() {
  const [modo, setModo] = useState<'esquematico' | 'real'>('esquematico');
  const [modelo, setModelo] = useState<ModeloCuartoCargado | null>(null);
  const [ajuste, setAjuste] = useState<AjusteModelo>(AJUSTE_POR_OMISION);
  const [mensaje, setMensaje] = useState('');
  // Modelos genéricos procedurales (cama, mobiliario, equipos, gammacámara) en el modo «Real»: encendidos por omisión.
  const [procedurales, setProcedurales] = useState(true);
  const importar = async (f: File) => {
    const formato = detectarFormato(f.name);
    if (!formato) { setMensaje(`Formato no reconocido: ${f.name} (usa .glb, .gltf, .ifc, .step o .stp)`); return; }
    const clave = `${f.name}|${f.size}|${f.lastModified}`;
    if (formato === 'gltf') { setModelo({ clave, nombre: f.name, formato, archivo: f }); setMensaje(`${f.name}: glTF/GLB listo`); return; }
    setMensaje(`${f.name}: teselando ${formato.toUpperCase()}…`);
    try {
      const mallas = await importarMallas(formato, new Uint8Array(await f.arrayBuffer()));
      setModelo({ clave, nombre: f.name, formato, mallas });
      setMensaje(`${f.name}: ${mallas.length} mallas`);
    } catch (e) { setMensaje((e as Error).message); }
  };
  return { modo, setModo, modelo, setModelo, ajuste, setAjuste, mensaje, importar, procedurales, setProcedurales };
}
export type EstadoBunker = ReturnType<typeof useBunkerReal>;

/** Paciente por omisión en el plano: la primera fuente de medicina nuclear, si no la primera fuente, si no el centro. */
export function pacienteDelPlano(sources: readonly RadiationSource[], huella: { x0: number; y0: number; x1: number; y1: number } | null): { x: number; y: number } | null {
  const nuc = sources.find((s) => s.modality?.category === 'nuclear') ?? sources[0];
  if (nuc) return { x: nuc.x, y: nuc.y };
  return huella ? { x: (huella.x0 + huella.x1) / 2, y: (huella.y0 + huella.y1) / 2 } : null;
}
