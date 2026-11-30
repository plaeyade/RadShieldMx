/**
 * Estado y cálculo de «Efectos de la radiación en la electrónica por tipo de sala» (bandera VITE_ELECTRONICA_SALAS,
 * dentro del panel de VITE_ELECTRONICA_TID_3D) para el Mapa RF 3D. El cuarto de I-131 sigue en usoElectronicaTID.ts;
 * este hook cubre las otras 12 salas con el motor de src/lib/rf/efectosSalas.ts. Docs: docs/ELECTRONICA-SALAS.md.
 */
import { useMemo, useState } from 'react';
import type { Barrier, RadiationSource } from '@/types/radshield';
import { nivelEnPunto, type Campo3D } from '@/lib/rf/campoRF3D';
import { SERVICIOS_RF } from '@/lib/rf/bandasRF';
import { COLOR_ESTADO_RF, COLOR_SEMAFORO, barrerasGammaDesdeParedes, estadoRF, type CampoTID, type EstadoRF, type Semaforo } from '@/lib/rf/electronicaTID';
import {
  SALAS, calcularCampoSala, cargaPorOmision, categoriaTG203, evaluarEquipoSala, factorCalibracion, importarCarga, recomendaciones,
  semaforoCombinado, superficieInterior_m2, type ContextoSala, type DefSala, type EquipoSala, type MedicionCamara, type ResultadoSala, type TipoSala,
} from '@/lib/rf/efectosSalas';
import type { EquipoEscena } from '@/lib/rf/escenaRF3D';
import type { ParedRF } from '@/lib/rf/mapaRF';
import { fmtGy } from './usoElectronicaTID';

export interface EntradaSala {
  activo: boolean;
  sala: TipoSala;
  paredes: readonly ParedRF[];
  barrerasPlano: readonly Barrier[];
  esc: number;
  techo_m: number;
  huella: { x0: number; y0: number; x1: number; y1: number } | null;
  campo: Campo3D | null;
  campos: Record<string, { campo: Campo3D | null }>;
  emisorDe: (servicioId: string) => { x: number; y: number; z_m: number } | null;
  /** Punto de referencia (isocentro, paciente, blanco) por omisión (px). */
  referenciaPorOmision: { x: number; y: number } | null;
}

export type ResultadoSalaRF = ResultadoSala & {
  servicio?: (typeof SERVICIOS_RF)[number]; nivel_dBm: number | null; estadoRF: EstadoRF;
  combinado: Semaforo; recomendaciones: string[];
};

/** Referencia de la sala en el plano del proyecto: la primera fuente de una modalidad de esa sala. */
export function referenciaSalaEnPlano(sala: TipoSala, sources: readonly RadiationSource[]): { x: number; y: number } | null {
  if (sala === 'i131') return null;
  const ids = SALAS[sala].modalidadesPlano;
  const s = sources.find((q) => q.modality && ids.includes(q.modality.id));
  return s ? { x: s.x, y: s.y } : null;
}

export function useEfectosSala(e: EntradaSala) {
  const [cargas, setCargas] = useState<Partial<Record<TipoSala, Record<string, number>>>>({});
  const [vida, setVida] = useState(10);
  const [refMod, setRefMod] = useState<{ x_m: number; y_m: number } | null>(null);
  const [posMod, setPosMod] = useState<Record<string, { x_m: number; y_m: number; z_m: number }>>({});
  const [incluirFuera, setIncluirFuera] = useState(true);
  const [mediciones, setMediciones] = useState<Partial<Record<TipoSala, MedicionCamara>>>({});
  const [tg203, setTg203] = useState({ dosis_Gy: 1, dependiente: false });
  const [mensajeCarga, setMensajeCarga] = useState<string[]>([]);

  const def: DefSala | null = e.sala !== 'i131' ? SALAS[e.sala] : null;
  const carga = useMemo(() => (def ? { ...cargaPorOmision(def), ...(cargas[def.id] ?? {}) } : {}), [def, cargas]);
  const fuentes = useMemo(() => (def ? def.fuentes(carga) : []), [def, carga]);
  const medicion = def ? mediciones[def.id] ?? null : null;
  const calibracion = useMemo(() => {
    if (!medicion) return {} as Record<string, number>;
    const f = fuentes.find((q) => q.id === medicion.fuenteId);
    const k = f ? factorCalibracion(f, medicion) : null;
    return k ? { [medicion.fuenteId]: k } : {};
  }, [medicion, fuentes]);

  const barreras = useMemo(() => barrerasGammaDesdeParedes(e.paredes, e.barrerasPlano), [e.paredes, e.barrerasPlano]);
  const referencia = useMemo(() => (refMod ? { x: refMod.x_m / e.esc, y: refMod.y_m / e.esc } : e.referenciaPorOmision), [refMod, e.referenciaPorOmision, e.esc]);
  const superficie = e.huella
    ? superficieInterior_m2((e.huella.x1 - e.huella.x0) * e.esc, (e.huella.y1 - e.huella.y0) * e.esc, e.techo_m)
    : def ? superficieInterior_m2(def.ejemplo.ancho_m, def.ejemplo.largo_m, e.techo_m) : 100;

  const ctx: ContextoSala | null = useMemo(() => (def && referencia ? {
    barreras, paredes: e.paredes, referencia, esc: e.esc, modalidad: def.modalidad, superficie_m2: superficie, vida_anios: vida, calibracion,
  } : null), [def, referencia, barreras, e.paredes, e.esc, superficie, vida, calibracion]);

  const equipos = useMemo(() => {
    if (!def || !referencia || !e.activo) return [] as (EquipoSala & { x: number; y: number; z: number })[];
    return def.equipos.filter((q) => incluirFuera || q.ubicacion !== 'fuera').map((q) => {
      const m = posMod[`${def.id}:${q.id}`];
      if (m) return { ...q, x: m.x_m / e.esc, y: m.y_m / e.esc, z: m.z_m };
      const em = q.enEmisorDe ? e.emisorDe(q.enEmisorDe) : null;
      if (em) return { ...q, x: em.x + q.dx_m / e.esc, y: em.y + q.dy_m / e.esc, z: em.z_m };
      return { ...q, x: referencia.x + q.dx_m / e.esc, y: referencia.y + q.dy_m / e.esc, z: q.z_m };
    });
  }, [def, referencia, incluirFuera, posMod, e]);

  const resultados: ResultadoSalaRF[] = useMemo(() => {
    if (!ctx || !e.activo) return [];
    return equipos.map((q) => {
      const r = evaluarEquipoSala(q, fuentes, ctx);
      const s = SERVICIOS_RF.find((x) => x.id === q.servicioRF);
      const c = e.campos[q.servicioRF]?.campo ?? null;
      const nivel = c ? nivelEnPunto(c, q.x * e.esc, q.y * e.esc, q.z) : null;
      const est: EstadoRF = s ? estadoRF(nivel, c?.umbral_dBm ?? s.umbral_dBm, c?.margen_dB ?? s.margen_dB) : 'sin-capa';
      return { ...r, servicio: s, nivel_dBm: nivel, estadoRF: est, combinado: semaforoCombinado(r.evaluacion.semRadiacion, est, q.requiereRF), recomendaciones: recomendaciones(r, est) };
    });
  }, [ctx, equipos, fuentes, e.activo, e.campos, e.esc]);

  const campoTID: CampoTID | null = useMemo(() => {
    if (!e.activo || !e.campo || !ctx) return null;
    const c = e.campo;
    return calcularCampoSala({ nx: c.nx, ny: c.ny, x0: c.x0, y0: c.y0, celda_px: c.celda_px, alturas_m: c.alturas_m }, fuentes, ctx);
  }, [e.activo, e.campo, ctx, fuentes]);

  const equiposEscena: EquipoEscena[] = resultados.map((r) => ({
    id: r.equipo.id, nombre: r.equipo.nombre, forma: r.equipo.forma,
    x_m: r.equipo.x * e.esc, y_m: r.equipo.y * e.esc, z_m: r.equipo.z, tam_m: r.equipo.tam_m,
    color: COLOR_SEMAFORO[r.combinado], colorRF: COLOR_ESTADO_RF[r.estadoRF],
    etiqueta: `${r.equipo.nombre}\n${fmtGy(r.dosisAnual_Gy)}/año${r.fluenciaAnual_n > 0 ? ` · ${r.fluenciaAnual_n.toExponential(1)} n/cm²` : ''} · ${r.nivel_dBm != null && Number.isFinite(r.nivel_dBm) ? `${r.nivel_dBm.toFixed(0)} dBm` : 'sin capa RF'}`,
  }));

  const conNeutrones = fuentes.some((f) => (f.neutrones_anio ?? 0) > 0);
  const categoria = categoriaTG203(tg203.dosis_Gy, tg203.dependiente, conNeutrones);

  const setCarga = (clave: string, v: number) => { if (def) setCargas((m) => ({ ...m, [def.id]: { ...(m[def.id] ?? {}), [clave]: v } })); };
  const setMedicion = (m: MedicionCamara | null) => { if (def) setMediciones((x) => ({ ...x, [def.id]: m ?? undefined })); };
  const importar = async (f: File) => {
    const r = importarCarga(await f.text(), e.sala);
    if (r.errores.length) { setMensajeCarga(r.errores); return; }
    const destino = r.sala && r.sala !== 'i131' ? r.sala : null;
    if (destino && destino !== e.sala) { setMensajeCarga([`El archivo es de «${SALAS[destino].nombre}»: cambia el tipo de sala para aplicarlo`, ...r.avisos]); return; }
    if (destino) setCargas((m) => ({ ...m, [destino]: { ...(m[destino] ?? {}), ...r.carga } }));
    setMensajeCarga([`${f.name}: ${Object.keys(r.carga).length} campos de carga aplicados`, ...r.avisos]);
  };

  return {
    def, carga, setCarga, fuentes, vida, setVida, referencia, setRefMod, setPosMod, incluirFuera, setIncluirFuera,
    medicion, setMedicion, calibracion, resultados, campoTID, equiposEscena, superficie,
    tg203, setTg203, categoria, conNeutrones, importar, mensajeCarga,
    etiquetaFuente: def ? `${def.etiquetaRef} · ${def.nombre}` : '', zFuente_m: def?.zRef_m ?? 1,
  };
}

export type EstadoSala = ReturnType<typeof useEfectosSala>;
