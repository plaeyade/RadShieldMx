/**
 * Mapa RF 3D multi-señal (bandera VITE_MAPA_RF_3D, apagada por omisión). Docs: docs/MAPA-RF-3D.md.
 * Capas: celular (700–3500 MHz), Wi-Fi 2.4/5/6 GHz, BLE, telemetría WMTS, repetidora/DAS y TV UHF; atenuación por
 * material y banda (ITU-R P.2040-3); cortes horizontales, volumen 3D en Babylon y modo «tiempo real» que fusiona
 * mediciones (CSV o WebSocket) con el modelo por kriging o IDW. Lee el plano; no lo modifica ni calcula dosis.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Layers3 } from 'lucide-react';
import { useCanvasStore } from '@/stores/canvasStore';
import { ELECTRONICA_SALAS, ELECTRONICA_TID_3D, RF_JUNTAS_FDTD, RF_SIONNA_MEDICIONES, VISOR_3D_BABYLON } from '@/lib/featureFlags';
import { ESCALA_EJEMPLO_SALA_M_PX, ejemploSala, type TipoSala } from '@/lib/rf/efectosSalas';
import { PanelEfectosSala, SelectorSala } from './mapaRF3D/EfectosSala';
import { referenciaSalaEnPlano, useEfectosSala } from './mapaRF3D/usoEfectosSala';
import { barrerasCuartoI131, ESCALA_CUARTO_I131_M_PX, NOMBRE_CUARTO_I131, PACIENTE_CUARTO_I131 } from '@/lib/rf/ejemploCuartoI131';
import { COLOR_SEMAFORO, corteTID, imagenCorteTID } from '@/lib/rf/electronicaTID';
import { buildMedicalScene } from '@/lib/medical3D/sceneBuilder';
import { colocacionModeloGlb } from '@/lib/medical3D/modelosEquipoGlb';
import { mobiliarioCuarto, PATRON_GAMMACAMARA, type ModeloColocado } from '@/lib/modelos3d/procedurales';
import { LeyendaTID, PanelBunkerReal, PanelElectronicaTID } from './mapaRF3D/ElectronicaTID';
import { pacienteDelPlano, useBunkerReal, useElectronicaTID, useTemaOscuro } from './mapaRF3D/usoElectronicaTID';
import { MATERIALES_RF } from '@/lib/rf/materialesRF';
import { paredesRFDesdePlano, type ParedRF } from '@/lib/rf/mapaRF';
import { BANDAS_DAS_MHZ, SERVICIOS_RF, tablaAtenuacionPorBanda, MUROS_REFERENCIA, type ServicioRF } from '@/lib/rf/bandasRF';
import { aplicarJuntas, juntasEjemploCuartoI131, type JuntaRF, type ResultadoJuntas } from '@/lib/rf/fugaJuntas';
import { escenaParaSionna } from '@/lib/rf/escenaSionna';
import { PanelJuntas, PanelSionnaMediciones } from './mapaRF3D/OndaCompleta';
import {
  calcularCampo3D, crearEvaluadorNivel3D, cobertura, corteHorizontal, huellaDeParedes, type Campo3D, type EmisorExterior, type EmisorInterior, type ParedRF3D,
} from '@/lib/rf/campoRF3D';
import { conectarEscaner, fusionarMediciones, parsearCSVMediciones, type Medicion, type MetodoFusion, type ResultadoFusion } from '@/lib/rf/fusionMediciones';
import type { DatosEscenaRF, EscenaRF3D } from '@/lib/rf/escenaRF3D';

interface Props { open: boolean; onOpenChange: (v: boolean) => void }

const COLOR_MATERIAL: Record<string, string> = {
  plomo: '#334155', acero: '#475569', concreto: '#a8a29e', ladrillo: '#b45309', yeso: '#e7e5e4', madera: '#a16207',
  vidrio: '#7dd3fc', vidrio_plomado: '#38bdf8', agua: '#2563eb',
};
const ALFA_MATERIAL: Record<string, number> = { vidrio: 0.25, vidrio_plomado: 0.3 };
const GRUPOS: { id: ServicioRF['grupo']; nombre: string }[] = [
  { id: 'celular', nombre: 'Celular LTE/5G' }, { id: 'wifi', nombre: 'Wi-Fi' }, { id: 'ble', nombre: 'BLE' },
  { id: 'wmts', nombre: 'Telemetría médica' }, { id: 'das', nombre: 'Repetidora / DAS' }, { id: 'tv', nombre: 'TV UHF' },
];

/** Rampa: gris bajo el umbral; rojo (umbral) → amarillo → verde (umbral + 30 dB). */
function rgba(v: number, umbral: number): [number, number, number, number] {
  if (!(v >= umbral)) return [100, 116, 139, 150];
  const t = Math.max(0, Math.min(1, (v - umbral) / 30));
  const h = 120 * t, s = 0.85, l = 0.5;
  const f = (n: number) => { const k = (n + h / 30) % 12; return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  return [Math.round(f(0) * 255), Math.round(f(8) * 255), Math.round(f(4) * 255), 175];
}

function imagenCorte(c: Campo3D, valores: Float32Array, alfa = 1): ImageData {
  const data = new Uint8ClampedArray(c.nx * c.ny * 4);
  for (let k = 0; k < c.nx * c.ny; k++) {
    const [r, g, b, a] = rgba(valores[k], c.umbral_dBm);
    data.set([r, g, b, Math.round(a * alfa)], k * 4);
  }
  return typeof ImageData !== 'undefined' ? new ImageData(data, c.nx, c.ny) : ({ data, width: c.nx, height: c.ny } as unknown as ImageData);
}

function Campo({ id, etiqueta, valor, onChange, paso = 1 }: { id: string; etiqueta: string; valor: number; onChange: (v: number) => void; paso?: number }) {
  return (
    <div className="space-y-0.5">
      <Label htmlFor={id} className="text-[10px] text-slate-600">{etiqueta}</Label>
      <Input id={id} type="number" step={paso} value={valor} className="h-7 text-xs"
        onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) onChange(v); }} />
    </div>
  );
}

/** Mediciones sintéticas deterministas (modelo + sesgo de −6 dB al este + ruido) para probar la fusión sin escáner. */
function medicionesSinteticas(c: Campo3D, n = 40): Medicion[] {
  const esc = c.celda_m / c.celda_px;
  let s = 12345;
  const rnd = () => { s = (s * 1103515245 + 12345) % 2 ** 31; return s / 2 ** 31; };
  const out: Medicion[] = [];
  const h = c.huella;
  for (let i = 0; i < n; i++) {
    const x = (h.x0 + rnd() * (h.x1 - h.x0)) * esc, y = (h.y0 + rnd() * (h.y1 - h.y0)) * esc, z = 1;
    const ii = Math.min(c.nx - 1, Math.max(0, Math.floor((x / esc - c.x0) / c.celda_px)));
    const jj = Math.min(c.ny - 1, Math.max(0, Math.floor((y / esc - c.y0) / c.celda_px)));
    const iz = c.alturas_m.reduce((b, a, k) => (Math.abs(a - z) < Math.abs(c.alturas_m[b] - z) ? k : b), 0);
    const modelo = c.nivel[(iz * c.ny + jj) * c.nx + ii];
    const sesgoEste = x > ((h.x0 + h.x1) / 2) * esc ? -6 : -1;
    out.push({ x_m: +x.toFixed(2), y_m: +y.toFixed(2), z_m: z, rssi_dBm: +(modelo + sesgoEste + (rnd() - 0.5) * 4).toFixed(1), servicio: c.servicio });
  }
  return out;
}

export default function MapaRF3DDialog({ open, onOpenChange }: Props) {
  const planoProyecto = useCanvasStore((s) => s.floorPlan);
  // VITE_ELECTRONICA_TID_3D: geometría del plano o el cuarto plomado de I-131 de ejemplo (sólo en el diálogo).
  const [geom, setGeom] = useState<'plano' | 'ejemplo'>(ELECTRONICA_TID_3D ? 'ejemplo' : 'plano');
  // VITE_ELECTRONICA_SALAS: tipo de sala (el I-131 conserva su modelo y su panel; las demás usan efectosSalas.ts).
  const [sala, setSala] = useState<TipoSala>('i131');
  const salaActiva = ELECTRONICA_TID_3D && ELECTRONICA_SALAS && sala !== 'i131';
  const ejemplo = useMemo(() => (ELECTRONICA_TID_3D && ELECTRONICA_SALAS && sala !== 'i131' ? ejemploSala(sala) : null), [sala]);
  const plano = useMemo(() => (ELECTRONICA_TID_3D && geom === 'ejemplo'
    ? (ejemplo
      ? { ...planoProyecto, name: ejemplo.nombre, scale_m_per_pixel: ESCALA_EJEMPLO_SALA_M_PX, barriers: ejemplo.barreras, sources: ejemplo.sources }
      : { ...planoProyecto, name: NOMBRE_CUARTO_I131, scale_m_per_pixel: ESCALA_CUARTO_I131_M_PX, barriers: barrerasCuartoI131(), sources: [] })
    : planoProyecto), [planoProyecto, geom, ejemplo]);
  const esc = plano.scale_m_per_pixel;
  const [activos, setActivos] = useState<string[]>(ELECTRONICA_TID_3D
    ? ['lte700', 'nr3500', 'wifi24', 'wifi5', 'ble', 'wmts608', 'tvuhf']
    : ['lte700', 'nr3500', 'wifi5', 'ble', 'wmts608', 'tvuhf']);
  const [capa3D, setCapa3D] = useState<'rf' | 'tid' | 'ambas'>(ELECTRONICA_TID_3D ? 'ambas' : 'rf');
  const oscuro = useTemaOscuro();
  const bunker = useBunkerReal();
  const [estadoReal, setEstadoReal] = useState('');
  const [visible, setVisible] = useState('ble');
  const [techo, setTecho] = useState(3);
  const [losa, setLosa] = useState(150);
  const [celda, setCelda] = useState(0.25);
  const [nExp, setNExp] = useState(2);
  const [tope, setTope] = useState(60);
  const [bandaDAS, setBandaDAS] = useState('1900');
  const [z, setZ] = useState(1.25);
  const [modo3D, setModo3D] = useState<'corte' | 'volumen'>('corte');
  const [ajustes, setAjustes] = useState<Record<string, { material: string; espesor_mm: number }>>({});
  const [emisoresMod, setEmisoresMod] = useState<Record<string, { x_m: number; y_m: number; z_m: number; pire_dBm: number }>>({});
  const [exteriorMod, setExteriorMod] = useState<Record<string, { azimut_deg: number; elevacion_deg: number; nivelFachada_dBm: number }>>({});
  const [csv, setCsv] = useState('');
  const [mediciones, setMediciones] = useState<Medicion[]>([]);
  const [erroresCSV, setErroresCSV] = useState<string[]>([]);
  const [metodo, setMetodo] = useState<MetodoFusion>('kriging');
  const [verFusion, setVerFusion] = useState(true);
  const [wsUrl, setWsUrl] = useState('ws://localhost:8765');
  const [wsEstado, setWsEstado] = useState<string>('desconectado');
  const cerrarWs = useRef<(() => void) | null>(null);
  // VITE_RF_JUNTAS_FDTD: juntas y puertas con la tabla de onda completa (por omisión, las del cuarto de ejemplo).
  const [juntas, setJuntas] = useState<JuntaRF[]>(() => (RF_JUNTAS_FDTD ? juntasEjemploCuartoI131() : []));
  const [juntasActivas, setJuntasActivas] = useState(RF_JUNTAS_FDTD);

  const paredes: ParedRF3D[] = useMemo(() => {
    const estructural = Object.fromEntries(plano.barriers.map((b) => [b.id, b.structuralElement]));
    return paredesRFDesdePlano(plano)
      .filter((w) => !estructural[w.id] || estructural[w.id] === 'wall')
      .map((w): ParedRF => { const a = ajustes[w.id]; return a ? { ...w, origenEspesor: 'manual', barrera: { capas: [a] } } : w; });
  }, [plano, ajustes]);

  const huella = useMemo(() => (paredes.length ? huellaDeParedes(paredes) : null), [paredes]);

  /** Emisor interior por omisión: 1 m al sur de la huella (pasillo), centrado, bajo el plafón. */
  const emisorInterior = useCallback((s: ServicioRF): EmisorInterior | null => {
    if (!huella) return null;
    const m = emisoresMod[s.id];
    const def = { x_m: ((huella.x0 + huella.x1) / 2) * esc, y_m: huella.y1 * esc + 1, z_m: techo - 0.3, pire_dBm: s.pire_dBm ?? 0 };
    const e = m ?? def;
    return { id: `${s.id}-e1`, nombre: s.grupo === 'wmts' ? 'Antena receptora' : s.grupo === 'das' ? 'Antena DAS' : s.grupo === 'ble' ? 'Gateway' : 'Punto de acceso', x: e.x_m / esc, y: e.y_m / esc, z_m: e.z_m, pire_dBm: e.pire_dBm };
  }, [huella, emisoresMod, esc, techo]);

  const emisorExterior = useCallback((s: ServicioRF): EmisorExterior => {
    const m = exteriorMod[s.id];
    return { id: `${s.id}-ext`, nombre: s.grupo === 'tv' ? 'Torre de TV' : 'Radiobase', azimut_deg: m?.azimut_deg ?? 45, elevacion_deg: m?.elevacion_deg ?? 5, nivelFachada_dBm: m?.nivelFachada_dBm ?? s.nivelFachada_dBm ?? -80 };
  }, [exteriorMod]);

  const campos = useMemo(() => {
    const out: Record<string, { campo: Campo3D | null; error: string | null; juntas?: ResultadoJuntas }> = {};
    if (!paredes.length) return out;
    const losaB = losa > 0 ? { capas: [{ material: 'concreto', espesor_mm: losa }] } : null;
    for (const id of activos) {
      const s = SERVICIOS_RF.find((x) => x.id === id);
      if (!s) continue;
      try {
        const ints = s.tipoEmisor === 'interior' ? [emisorInterior(s)].filter((e): e is EmisorInterior => !!e) : [];
        const exts = s.tipoEmisor === 'exterior' ? [emisorExterior(s)] : [];
        const opts = {
          escala_m_px: esc, celda_m: celda, n: nExp, topeFugaConductor_dB: tope,
          envolvente: { techo_m: techo, losaTecho: losaB, losaPiso: losaB },
          f_MHz: s.grupo === 'das' ? BANDAS_DAS_MHZ[bandaDAS] : undefined,
        };
        let c = calcularCampo3D(s, paredes, { interiores: ints, exteriores: exts }, opts);
        let rj: ResultadoJuntas | undefined;
        if (RF_JUNTAS_FDTD && juntasActivas && juntas.length) {
          rj = aplicarJuntas(c, crearEvaluadorNivel3D(s, paredes, { interiores: ints, exteriores: exts }, opts), juntas, paredes);
          c = { ...c, nivel: rj.nivel };
        }
        out[id] = { campo: c, error: null, juntas: rj };
      } catch (e) { out[id] = { campo: null, error: (e as Error).message }; }
    }
    return out;
  }, [paredes, activos, esc, celda, nExp, tope, techo, losa, bandaDAS, emisorInterior, emisorExterior, juntas, juntasActivas]);

  const servicioVisible = SERVICIOS_RF.find((s) => s.id === visible)!;
  const campo = campos[visible]?.campo ?? null;
  const medVisibles = useMemo(() => mediciones.filter((m) => !m.servicio || m.servicio === visible), [mediciones, visible]);

  const fusion: { r: ResultadoFusion | null; error: string | null } = useMemo(() => {
    if (!campo || !medVisibles.length) return { r: null, error: null };
    try { return { r: fusionarMediciones(campo, medVisibles, metodo), error: null }; } catch (e) { return { r: null, error: (e as Error).message }; }
  }, [campo, medVisibles, metodo]);

  const nivelMostrado = campo ? (verFusion && fusion.r ? fusion.r.nivel : campo.nivel) : null;
  const corte = useMemo(() => (campo && nivelMostrado ? corteHorizontal({ ...campo, nivel: nivelMostrado }, z) : null), [campo, nivelMostrado, z]);

  // ── Electrónica en el cuarto (TID) ──
  const emisorDe = useCallback((id: string) => {
    const s = SERVICIOS_RF.find((x) => x.id === id);
    const e = s && s.tipoEmisor === 'interior' ? emisorInterior(s) : null;
    return e ? { x: e.x, y: e.y, z_m: e.z_m } : null;
  }, [emisorInterior]);
  const pacientePorOmision = useMemo(() => (geom === 'ejemplo' && ELECTRONICA_TID_3D ? { ...PACIENTE_CUARTO_I131 } : pacienteDelPlano(plano.sources, huella)), [geom, plano.sources, huella]);
  const tidBase = useElectronicaTID({ paredes, barrerasPlano: plano.barriers, esc, campo: ELECTRONICA_TID_3D && !salaActiva ? campo : null, campos, emisorDe, pacientePorOmision });
  const referenciaSala = useMemo(() => (ejemplo && geom === 'ejemplo' ? ejemplo.referencia : referenciaSalaEnPlano(sala, plano.sources) ?? pacienteDelPlano(plano.sources, huella)), [ejemplo, geom, sala, plano.sources, huella]);
  const efx = useEfectosSala({ activo: salaActiva, sala, paredes, barrerasPlano: plano.barriers, esc, techo_m: techo, huella, campo: salaActiva ? campo : null, campos, emisorDe, referenciaPorOmision: referenciaSala });
  // Vista común (heat map, lienzo y escena 3D): el cuarto de I-131 o la sala elegida.
  const vt = useMemo(() => (salaActiva
    ? { campoTID: efx.campoTID, paciente: efx.referencia, equiposEscena: efx.equiposEscena, etiqueta: efx.etiquetaFuente, z_m: efx.zFuente_m,
      marcas: efx.resultados.map((r) => ({ x: r.equipo.x, y: r.equipo.y, nombre: r.equipo.nombre, color: COLOR_SEMAFORO[r.combinado] })) }
    : { campoTID: tidBase.campoTID, paciente: tidBase.paciente, equiposEscena: tidBase.equiposEscena, etiqueta: `Paciente I-131 ${(tidBase.p.A0_MBq / 1000).toFixed(1)} GBq`, z_m: tidBase.p.zPaciente_m,
      marcas: tidBase.resultados.map((r) => ({ x: r.equipo.x, y: r.equipo.y, nombre: r.equipo.nombre, color: COLOR_SEMAFORO[r.evaluacion.semaforo] })) }),
  // eslint-disable-next-line react-hooks/exhaustive-deps -- equiposEscena se deriva de resultados y esc
  [salaActiva, efx.campoTID, efx.referencia, efx.resultados, efx.etiquetaFuente, efx.zFuente_m, tidBase.campoTID, tidBase.paciente, tidBase.resultados, tidBase.p, esc]);
  // `tid` = lo que ven la escena 3D y el búnker «Real»: el cuarto de I-131 o la sala elegida (mismo contrato).
  const tid = useMemo(() => (salaActiva
    ? { ...tidBase, paciente: efx.referencia, equiposEscena: efx.equiposEscena, p: { ...tidBase.p, zPaciente_m: efx.zFuente_m } }
    : tidBase),
  // eslint-disable-next-line react-hooks/exhaustive-deps -- equiposEscena se deriva de resultados
  [salaActiva, tidBase, efx.referencia, efx.resultados, efx.zFuente_m]);
  const verTID = ELECTRONICA_TID_3D && capa3D !== 'rf' && !!vt.campoTID;
  // En «volumen» la RF no se raya en cada corte (se vuelve ilegible): la conectividad queda en los anillos de los equipos.
  const campoDosis = vt.campoTID;
  const imagenTID = useCallback((zz: number, alfa: number, conRF = true) => campoDosis
    ? imagenCorteTID(campoDosis, corteTID(campoDosis, zz), { alfa, rf: conRF && capa3D === 'ambas' && campo && nivelMostrado ? { nivel: corteHorizontal({ ...campo, nivel: nivelMostrado }, zz), umbral_dBm: campo.umbral_dBm } : undefined })
    : null, [campoDosis, capa3D, campo, nivelMostrado]);
  const glbEquipos = useMemo(() => {
    if (!ELECTRONICA_TID_3D || bunker.modo !== 'real' || !plano.sources.length) return [];
    // Mismo pipeline que la vista 3D del búnker: equipo de la escena médica → modelo GLB (VITE_EQUIPO_GLB_BASE).
    return buildMedicalScene(plano).equipment
      .filter((q) => !/captaci|uptake/i.test(q.name))
      .map((q) => ({ q, c: colocacionModeloGlb(q) }))
      .filter((x): x is { q: typeof x.q; c: NonNullable<typeof x.c> } => !!x.c)
      .map(({ q, c }) => ({ id: q.id, url: c.url, posicion: [c.posicion[0], c.posicion[1], -c.posicion[2]] as [number, number, number], rotacionY: c.rotacionY, etiqueta: c.modelo.equipo }));
  }, [bunker.modo, plano]);
  // Modo «Real»: mobiliario genérico alrededor del paciente (y el baño y el pasillo en el cuarto de ejemplo) y, en el
  // búnker, la gammacámara genérica para cada SPECT del plano (no hay GLB con licencia compatible).
  const mobiliario: ModeloColocado[] = useMemo(() => {
    if (!ELECTRONICA_TID_3D || bunker.modo !== 'real' || !bunker.procedurales) return [];
    const m = tid.paciente ? mobiliarioCuarto({ x_m: tid.paciente.x * esc, y_m: tid.paciente.y * esc }, geom === 'ejemplo') : [];
    if (plano.sources.length) {
      buildMedicalScene(plano).equipment
        .filter((q) => PATRON_GAMMACAMARA.test(q.name) && !colocacionModeloGlb(q))
        .forEach((q) => m.push({ id: `spect-${q.id}`, tipo: 'gammacamara_spect', x_m: q.position[0], y_m: q.position[2], z_m: 0, rotY: q.rotationY, etiqueta: q.name }));
    }
    return m;
  }, [bunker.modo, bunker.procedurales, tid.paciente, esc, geom, plano]);

  // ── Lienzo 2D (corte) ──
  const lienzo = useRef<HTMLCanvasElement | null>(null);
  const [lienzoMontado, setLienzoMontado] = useState(0);
  const refLienzo = useCallback((el: HTMLCanvasElement | null) => { lienzo.current = el; if (el) setLienzoMontado((n) => n + 1); }, []);
  useEffect(() => {
    const cv = lienzo.current;
    if (!cv || !campo || !corte) return;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    const ancho = campo.nx * campo.celda_px, alto = campo.ny * campo.celda_px;
    const k = Math.min(520 / ancho, 360 / alto);
    const cssW = Math.ceil(ancho * k), cssH = Math.ceil(alto * k);
    const dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
    cv.width = Math.round(cssW * dpr); cv.height = Math.round(cssH * dpr);
    cv.style.width = `${cssW}px`; cv.style.height = `${cssH}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);
    const X = (x: number) => (x - campo.x0) * k, Y = (y: number) => (y - campo.y0) * k;
    const borde = (n: number) => Math.round(n * campo.celda_px * k * dpr) / dpr;
    const imgTID = verTID ? imagenTID(z, 0.92) : null;
    if (imgTID && typeof document !== 'undefined') {
      const off = document.createElement('canvas');
      off.width = imgTID.width; off.height = imgTID.height;
      off.getContext('2d')?.putImageData(imgTID, 0, 0);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(off, 0, 0, cssW, cssH);
    } else for (let j = 0; j < campo.ny; j++) for (let i = 0; i < campo.nx; i++) {
      const [r, g, b, a] = rgba(corte[j * campo.nx + i], campo.umbral_dBm);
      ctx.fillStyle = `rgba(${r},${g},${b},${(a / 255).toFixed(3)})`;
      const x0 = borde(i), x1 = borde(i + 1), y0 = borde(j), y1 = borde(j + 1);
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    }
    for (const w of paredes) {
      const p = campo.perdidasPared[w.id];
      ctx.strokeStyle = COLOR_MATERIAL[w.barrera.capas[0]?.material] ?? '#475569';
      ctx.lineWidth = p?.limitadaPorFuga ? 4 : 2.5;
      ctx.beginPath(); ctx.moveTo(X(w.x1), Y(w.y1)); ctx.lineTo(X(w.x2), Y(w.y2)); ctx.stroke();
    }
    const s = servicioVisible;
    if (s.tipoEmisor === 'interior') {
      const e = emisorInterior(s);
      if (e) { ctx.fillStyle = '#2563eb'; ctx.beginPath(); ctx.arc(X(e.x), Y(e.y), 5, 0, 2 * Math.PI); ctx.fill(); ctx.fillStyle = '#0f172a'; ctx.font = '10px sans-serif'; ctx.fillText(e.nombre, X(e.x) + 7, Y(e.y) - 5); }
    } else {
      const e = emisorExterior(s);
      const az = (e.azimut_deg * Math.PI) / 180, cx = cssW / 2, cy = cssH / 2, r = Math.min(cssW, cssH) / 2 - 12;
      const ax = cx + Math.sin(az) * r, ay = cy - Math.cos(az) * r;
      ctx.strokeStyle = '#2563eb'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(ax - Math.sin(az) * 26, ay + Math.cos(az) * 26); ctx.stroke();
      ctx.fillStyle = '#0f172a'; ctx.font = '10px sans-serif'; ctx.fillText(`${e.nombre} (az ${e.azimut_deg}°)`, Math.min(cssW - 110, Math.max(2, ax - 50)), Math.max(10, Math.min(cssH - 4, ay + (ay < cy ? 14 : -6))));
    }
    if (ELECTRONICA_TID_3D && capa3D !== 'rf') {
      if (vt.paciente) { ctx.fillStyle = '#a855f7'; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(X(vt.paciente.x), Y(vt.paciente.y), 6, 0, 2 * Math.PI); ctx.fill(); ctx.stroke(); }
      for (const r of vt.marcas) {
        ctx.fillStyle = r.color; ctx.strokeStyle = '#0f172a'; ctx.lineWidth = 1;
        ctx.fillRect(X(r.x) - 4, Y(r.y) - 4, 8, 8); ctx.strokeRect(X(r.x) - 4, Y(r.y) - 4, 8, 8);
        ctx.fillStyle = oscuro ? '#f8fafc' : '#0f172a'; ctx.font = '9px sans-serif'; ctx.fillText(r.nombre.split(' ')[0], X(r.x) + 6, Y(r.y) + 3);
      }
    }
    for (const m of medVisibles) {
      const px = m.x_m / esc, py = m.y_m / esc;
      ctx.strokeStyle = '#0f172a'; ctx.fillStyle = '#ffffff'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(X(px), Y(py), 2.6, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
    }
  }, [lienzoMontado, campo, corte, paredes, servicioVisible, emisorInterior, emisorExterior, medVisibles, esc, verTID, imagenTID, z, capa3D, vt.paciente, vt.marcas, oscuro]);

  // ── Vista 3D (Babylon, carga diferida) ──
  const lienzo3D = useRef<HTMLCanvasElement | null>(null);
  const escena = useRef<EscenaRF3D | null>(null);
  const [estado3D, setEstado3D] = useState<'cargando' | 'listo' | 'sin-webgl' | 'apagado'>(VISOR_3D_BABYLON ? 'cargando' : 'apagado');
  const [lienzo3DMontado, setLienzo3DMontado] = useState(0);
  const refLienzo3D = useCallback((el: HTMLCanvasElement | null) => { lienzo3D.current = el; if (el) setLienzo3DMontado((n) => n + 1); }, []);

  const datosEscena: DatosEscenaRF | null = useMemo(() => {
    if (!campo || !nivelMostrado) return null;
    const cortes = verTID
      ? (modo3D === 'volumen'
        ? campo.alturas_m.map((zz) => ({ z_m: zz, imagen: imagenTID(zz, 0.5, false)!, alfa: 0.55 }))
        : [{ z_m: z, imagen: imagenTID(z, 0.92)!, alfa: 0.95 }])
      : modo3D === 'volumen'
        ? campo.alturas_m.map((zz) => ({ z_m: zz, imagen: imagenCorte(campo, corteHorizontal({ ...campo, nivel: nivelMostrado }, zz), 0.55), alfa: 0.6 }))
        : [{ z_m: z, imagen: imagenCorte(campo, corte!), alfa: 0.95 }];
    const s = servicioVisible;
    const emisores: DatosEscenaRF['emisores'] = [];
    if (s.tipoEmisor === 'interior') { const e = emisorInterior(s); if (e) emisores.push({ x: e.x, y: e.y, z_m: e.z_m, color: '#2563eb', etiqueta: e.nombre }); }
    return {
      escala_m_px: esc, techo_m: techo,
      paredes: paredes.map((w) => {
        const mat = w.barrera.capas[0]?.material ?? 'concreto';
        return { id: w.id, x1: w.x1, y1: w.y1, x2: w.x2, y2: w.y2, espesor_m: w.barrera.capas.reduce((a, c) => a + c.espesor_mm, 0) / 1000, color: COLOR_MATERIAL[mat] ?? '#a8a29e', alfa: ALFA_MATERIAL[mat] ?? 0.32 };
      }),
      cortes,
      malla: { x0: campo.x0, y0: campo.y0, ancho_px: campo.nx * campo.celda_px, alto_px: campo.ny * campo.celda_px },
      emisores,
      mediciones: medVisibles.map((m) => ({ x_m: m.x_m, y_m: m.y_m, z_m: m.z_m, color: '#111827' })),
      ...(ELECTRONICA_TID_3D ? {
        tema: oscuro ? 'oscuro' as const : 'claro' as const,
        modoBunker: bunker.modo,
        paciente: tid.paciente ? { x_m: tid.paciente.x * esc, y_m: tid.paciente.y * esc, z_m: tid.p.zPaciente_m, etiqueta: salaActiva ? efx.etiquetaFuente : `Paciente I-131 ${(tid.p.A0_MBq / 1000).toFixed(1)} GBq` } : undefined,
        equipos: tid.equiposEscena,
        glbEquipos,
        procedurales: bunker.procedurales,
        mobiliario,
        modeloCuarto: bunker.modelo ? { clave: `${bunker.modelo.clave}|${JSON.stringify(bunker.ajuste)}`, formato: bunker.modelo.formato, archivo: bunker.modelo.archivo, mallas: bunker.modelo.mallas, ajuste: bunker.ajuste } : null,
      } : {}),
    };
  }, [campo, nivelMostrado, modo3D, z, corte, servicioVisible, emisorInterior, esc, techo, paredes, medVisibles, verTID, imagenTID, oscuro, bunker.modo, bunker.modelo, bunker.ajuste, bunker.procedurales, mobiliario, tid.paciente, tid.p, tid.equiposEscena, glbEquipos]);

  useEffect(() => {
    if (!VISOR_3D_BABYLON || !lienzo3D.current || !datosEscena) return;
    if (escena.current) { escena.current.actualizar(datosEscena); return; }
    let cancelado = false;
    const cv = lienzo3D.current;
    const gl = cv.getContext('webgl2') ?? cv.getContext('webgl');
    if (!gl) { setEstado3D('sin-webgl'); return; }
    import('@/lib/rf/escenaRF3D').then(({ crearEscenaRF3D }) => {
      if (cancelado || !lienzo3D.current) return;
      escena.current = crearEscenaRF3D(lienzo3D.current, datosEscena, setEstadoReal);
      setEstado3D('listo');
    }).catch(() => setEstado3D('sin-webgl'));
    return () => { cancelado = true; };
  }, [datosEscena, lienzo3DMontado]);
  useEffect(() => () => { escena.current?.dispose(); escena.current = null; cerrarWs.current?.(); }, []);

  const cargarCSV = (texto: string) => {
    const { mediciones: m, errores } = parsearCSVMediciones(texto);
    setErroresCSV(errores.slice(0, 5));
    setMediciones(m.map((x) => ({ ...x, servicio: x.servicio ?? visible })));
  };
  const conectar = () => {
    cerrarWs.current?.();
    cerrarWs.current = conectarEscaner(wsUrl, (m) => setMediciones((prev) => [...prev, ...m.map((x) => ({ ...x, servicio: x.servicio ?? visible }))].slice(-2000)), (e, d) => setWsEstado(d ? `${e}: ${d}` : e));
  };

  const tabla = useMemo(() => tablaAtenuacionPorBanda(SERVICIOS_RF.filter((s) => activos.includes(s.id)), MUROS_REFERENCIA, tope), [activos, tope]);
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  const fmt = (v: number) => (Number.isFinite(v) ? v.toFixed(1) : '—');

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-6xl max-h-[94vh] overflow-y-auto" data-testid="mapa-rf3d-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Layers3 className="w-5 h-5 text-blue-600" /> Mapa RF 3D multi-señal (celular, Wi-Fi, BLE, telemetría, DAS, TV)
          </DialogTitle>
        </DialogHeader>
        <p className="text-[11px] text-slate-600">
          Modelo multi-pared 3D por banda (COST 231 / ITU-R P.2040-3): cada capa usa la pérdida de sus muros y losas a su
          frecuencia. Es una guía para ubicar antenas y repetidoras: el error típico es de 6 a 10 dB hasta fusionar
          mediciones. No es un cálculo de blindaje ni de dosis.
        </p>

        {ELECTRONICA_TID_3D && (
          <div className="flex flex-wrap items-center gap-3 text-[11px]" data-testid="tid-geometria">
            <span className="font-semibold">Geometría:</span>
            {ELECTRONICA_SALAS && <SelectorSala sala={sala} onChange={setSala} />}
            <label className="flex items-center gap-1"><input type="radio" checked={geom === 'ejemplo'} onChange={() => setGeom('ejemplo')} data-testid="tid-geom-ejemplo" /> {ejemplo ? ejemplo.nombre : NOMBRE_CUARTO_I131}</label>
            <label className="flex items-center gap-1"><input type="radio" checked={geom === 'plano'} onChange={() => setGeom('plano')} data-testid="tid-geom-plano" /> plano del proyecto</label>
            <span className="text-slate-500 dark:text-slate-400">(el diálogo no modifica el plano)</span>
          </div>
        )}

        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px]" data-testid="rf3d-capas">
          {GRUPOS.map((g) => (
            <div key={g.id} className="flex flex-wrap items-center gap-x-2">
              <span className="font-semibold text-slate-700">{g.nombre}:</span>
              {SERVICIOS_RF.filter((s) => s.grupo === g.id).map((s) => (
                <label key={s.id} className="flex items-center gap-1">
                  <input type="checkbox" checked={activos.includes(s.id)} data-testid={`rf3d-capa-${s.id}`}
                    onChange={(e) => {
                      setActivos((a) => (e.target.checked ? [...a, s.id] : a.filter((x) => x !== s.id)));
                      if (e.target.checked) setVisible(s.id);
                    }} />
                  {s.nombre.replace(/^(LTE|Wi-Fi|Telemetría médica WMTS) ?/, '').replace('(telemetría)', '') || s.nombre}
                </label>
              ))}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-3 md:grid-cols-8 gap-2">
          <div className="space-y-0.5 col-span-2">
            <Label htmlFor="rf3d-visible" className="text-[10px] text-slate-600">Capa mostrada</Label>
            <select id="rf3d-visible" data-testid="rf3d-visible" className="border rounded px-1 h-7 text-xs w-full" value={visible} onChange={(e) => setVisible(e.target.value)}>
              {SERVICIOS_RF.filter((s) => activos.includes(s.id)).map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
            </select>
          </div>
          <Campo id="rf3d-techo" etiqueta="Plafón / losa (m)" valor={techo} onChange={(v) => setTecho(Math.min(8, Math.max(2, v)))} paso={0.1} />
          <Campo id="rf3d-losa" etiqueta="Losa concreto (mm)" valor={losa} onChange={(v) => setLosa(Math.max(0, v))} paso={10} />
          <Campo id="rf3d-celda" etiqueta="Celda (m)" valor={celda} onChange={(v) => setCelda(Math.max(0.1, v))} paso={0.05} />
          <Campo id="rf3d-n" etiqueta="Exponente n" valor={nExp} onChange={(v) => setNExp(Math.min(4, Math.max(1.5, v)))} paso={0.1} />
          <Campo id="rf3d-tope" etiqueta="Fuga muro plomado (dB)" valor={tope} onChange={setTope} />
          {activos.includes('das') && (
            <div className="space-y-0.5">
              <Label htmlFor="rf3d-das" className="text-[10px] text-slate-600">Banda del DAS (MHz)</Label>
              <select id="rf3d-das" className="border rounded px-1 h-7 text-xs w-full" value={bandaDAS} onChange={(e) => setBandaDAS(e.target.value)}>
                {Object.keys(BANDAS_DAS_MHZ).map((b) => <option key={b} value={b}>{b}</option>)}
              </select>
            </div>
          )}
        </div>

        <div className="grid grid-cols-3 md:grid-cols-8 gap-2 items-end" data-testid="rf3d-emisor">
          <p className="text-[11px] col-span-3 md:col-span-2 text-slate-700">
            <b>{servicioVisible.tipoEmisor === 'interior' ? 'Emisor interior' : 'Señal exterior'}</b> · {servicioVisible.f_MHz} MHz · umbral {servicioVisible.umbral_dBm} dBm ({servicioVisible.metrica})
          </p>
          {servicioVisible.tipoEmisor === 'interior' ? (() => {
            const e = emisorInterior(servicioVisible);
            if (!e) return null;
            const cur = { x_m: e.x * esc, y_m: e.y * esc, z_m: e.z_m, pire_dBm: e.pire_dBm };
            const set = (k: keyof typeof cur) => (v: number) => setEmisoresMod((m) => ({ ...m, [visible]: { ...cur, [k]: v } }));
            return <>
              <Campo id="rf3d-ex" etiqueta="x (m)" valor={+cur.x_m.toFixed(2)} onChange={set('x_m')} paso={0.25} />
              <Campo id="rf3d-ey" etiqueta="y (m)" valor={+cur.y_m.toFixed(2)} onChange={set('y_m')} paso={0.25} />
              <Campo id="rf3d-ez" etiqueta="z (m)" valor={+cur.z_m.toFixed(2)} onChange={set('z_m')} paso={0.1} />
              <Campo id="rf3d-epire" etiqueta="PIRE (dBm)" valor={cur.pire_dBm} onChange={set('pire_dBm')} />
            </>;
          })() : (() => {
            const e = emisorExterior(servicioVisible);
            const cur = { azimut_deg: e.azimut_deg, elevacion_deg: e.elevacion_deg, nivelFachada_dBm: e.nivelFachada_dBm };
            const set = (k: keyof typeof cur) => (v: number) => setExteriorMod((m) => ({ ...m, [visible]: { ...cur, [k]: v } }));
            return <>
              <Campo id="rf3d-az" etiqueta="Azimut (°)" valor={cur.azimut_deg} onChange={set('azimut_deg')} paso={15} />
              <Campo id="rf3d-el" etiqueta="Elevación (°)" valor={cur.elevacion_deg} onChange={set('elevacion_deg')} />
              <Campo id="rf3d-fach" etiqueta="Nivel en fachada (dBm)" valor={cur.nivelFachada_dBm} onChange={set('nivelFachada_dBm')} />
            </>;
          })()}
        </div>
        {servicioVisible.nota && <p className="text-[10px] text-amber-700">{servicioVisible.nota}</p>}
        {campos[visible]?.error && <p className="text-xs text-amber-700" role="alert">{campos[visible].error}</p>}
        {!paredes.length && <p className="text-xs text-amber-700" role="alert">El plano no tiene muros. Dibuja la planta (o carga «Guíame») y vuelve a abrir.</p>}

        {campo && corte && (
          <div className="grid lg:grid-cols-2 gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-[11px]">
                <Label htmlFor="rf3d-z" className="text-[11px]">Corte horizontal a z =</Label>
                <input id="rf3d-z" data-testid="rf3d-z" type="range" min={campo.alturas_m[0]} max={campo.alturas_m[campo.nz - 1]} step={0.05} value={z} onChange={(e) => setZ(Number(e.target.value))} />
                <span data-testid="rf3d-z-valor">{z.toFixed(2)} m</span>
              </div>
              <canvas ref={refLienzo} className="border rounded" aria-label="Corte horizontal del nivel de señal" data-testid="rf3d-corte" />
              {verTID ? <LeyendaTID conRF={capa3D === 'ambas'} /> : <p className="text-[10px] text-slate-600"><span className="inline-block w-3 h-3 align-middle bg-green-500/70 mr-1" />≥ umbral + 30 dB · <span className="inline-block w-3 h-3 align-middle bg-red-500/70 mx-1" />en el umbral · <span className="inline-block w-3 h-3 align-middle bg-slate-500/60 mx-1" />sin servicio · ○ medición</p>}
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-[11px]">
                <span className="font-semibold">Vista 3D</span>
                <label className="flex items-center gap-1"><input type="radio" checked={modo3D === 'corte'} onChange={() => setModo3D('corte')} data-testid="rf3d-modo-corte" /> corte</label>
                <label className="flex items-center gap-1"><input type="radio" checked={modo3D === 'volumen'} onChange={() => setModo3D('volumen')} data-testid="rf3d-modo-volumen" /> volumen ({campo.nz} cortes)</label>
                {(['iso', 'planta', 'lateral'] as const).map((v) => <button key={v} type="button" className="border rounded px-1.5" data-testid={`rf3d-vista-${v}`} onClick={() => escena.current?.vista(v)}>{v}</button>)}
                <span className="text-slate-500" data-testid="rf3d-estado-3d">{estado3D}</span>
              </div>
              {ELECTRONICA_TID_3D && (
                <div className="flex flex-wrap items-center gap-2 text-[11px]" data-testid="tid-capa3d">
                  <span className="font-semibold">Capa</span>
                  {([['rf', 'RF (conectividad)'], ['tid', 'Dosis TID (daño)'], ['ambas', 'Ambas']] as const).map(([v, t]) => (
                    <label key={v} className="flex items-center gap-1"><input type="radio" checked={capa3D === v} onChange={() => setCapa3D(v)} data-testid={`tid-capa-${v}`} /> {t}</label>
                  ))}
                </div>
              )}
              {ELECTRONICA_TID_3D && <PanelBunkerReal b={bunker} estadoEscena={estadoReal} nGlb={glbEquipos.length} nProcedurales={mobiliario.length + (bunker.modo === 'real' ? tid.equiposEscena.length : 0)} />}
              {VISOR_3D_BABYLON
                ? <canvas ref={refLienzo3D} className="border rounded w-full h-[360px] touch-none" aria-label="Volumen 3D del nivel de señal" data-testid="rf3d-lienzo-3d" />
                : <p className="text-[11px] text-slate-500">La vista 3D usa Babylon (VITE_VISOR_3D_BABYLON); está apagada en este build.</p>}
            </div>
          </div>
        )}

        {ELECTRONICA_TID_3D && campo && !salaActiva && <PanelElectronicaTID t={tid} esc={esc} />}
        {salaActiva && campo && <PanelEfectosSala s={efx} esc={esc} />}

        <table className="w-full text-[10px]" data-testid="rf3d-cobertura">
          <thead><tr className="text-left text-slate-500"><th>Capa</th><th>f (MHz)</th><th>Emisor</th><th>Volumen: buena / marginal / sin servicio</th><th>Corte z = {z.toFixed(2)} m</th></tr></thead>
          <tbody>
            {activos.map((id) => {
              const s = SERVICIOS_RF.find((x) => x.id === id)!, c = campos[id]?.campo;
              if (!c) return <tr key={id} className="border-t"><td>{s.nombre}</td><td colSpan={4} className="text-amber-700">{campos[id]?.error ?? '—'}</td></tr>;
              const v = cobertura(c.nivel, c.umbral_dBm, c.margen_dB), h = cobertura(corteHorizontal(c, z), c.umbral_dBm, c.margen_dB);
              return (
                <tr key={id} className={`border-t ${id === visible ? 'bg-blue-50' : ''}`}>
                  <td>{s.nombre}</td><td>{c.f_MHz}</td><td>{s.tipoEmisor}</td>
                  <td>{pct(v.buena)} / {pct(v.marginal)} / {pct(v.sinServicio)}</td>
                  <td>{pct(h.buena)} / {pct(h.marginal)} / {pct(h.sinServicio)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>

        <div className="border rounded p-2 space-y-1.5" data-testid="rf3d-tiempo-real">
          <p className="text-[11px] font-semibold">Tiempo real: mediciones del escáner (RSSI por punto) fusionadas con el modelo</p>
          <div className="grid md:grid-cols-[1fr_auto] gap-2">
            <textarea aria-label="CSV de mediciones" data-testid="rf3d-csv" className="border rounded text-[10px] font-mono p-1 h-16" placeholder={'x_m,y_m,z_m,rssi_dBm,servicio\n1.20,0.80,1.0,-71.5,ble'} value={csv} onChange={(e) => setCsv(e.target.value)} />
            <div className="flex flex-col gap-1 text-[11px]">
              <button type="button" className="border rounded px-2" onClick={() => cargarCSV(csv)} data-testid="rf3d-cargar-csv">Cargar CSV</button>
              <input type="file" accept=".csv,text/csv" aria-label="Archivo CSV" className="text-[10px] w-44" onChange={async (e) => { const f = e.target.files?.[0]; if (f) { const t = await f.text(); setCsv(t); cargarCSV(t); } }} />
              <button type="button" className="border rounded px-2" disabled={!campo} data-testid="rf3d-sinteticas" onClick={() => campo && setMediciones(medicionesSinteticas(campo))}>Mediciones sintéticas</button>
              <button type="button" className="border rounded px-2" onClick={() => setMediciones([])}>Borrar</button>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <Label htmlFor="rf3d-ws" className="text-[11px]">WebSocket</Label>
            <Input id="rf3d-ws" className="h-7 text-xs w-56" value={wsUrl} onChange={(e) => setWsUrl(e.target.value)} />
            <button type="button" className="border rounded px-2" data-testid="rf3d-ws-conectar" onClick={conectar}>Conectar</button>
            <button type="button" className="border rounded px-2" onClick={() => { cerrarWs.current?.(); cerrarWs.current = null; }}>Desconectar</button>
            <span data-testid="rf3d-ws-estado" className="text-slate-600">{wsEstado}</span>
            <Label htmlFor="rf3d-metodo" className="text-[11px] ml-2">Método</Label>
            <select id="rf3d-metodo" className="border rounded px-1 h-7 text-xs" value={metodo} onChange={(e) => setMetodo(e.target.value as MetodoFusion)}>
              <option value="kriging">Kriging ordinario (residuo)</option>
              <option value="idw">IDW (residuo, radio 3 m)</option>
            </select>
            <label className="flex items-center gap-1"><input type="checkbox" checked={verFusion} onChange={(e) => setVerFusion(e.target.checked)} data-testid="rf3d-ver-fusion" /> mostrar fusionado</label>
          </div>
          {erroresCSV.length > 0 && <p className="text-[10px] text-amber-700">{erroresCSV.join(' · ')}</p>}
          {fusion.error && <p className="text-[10px] text-amber-700">{fusion.error}</p>}
          <p className="text-[11px]" data-testid="rf3d-fusion-resumen">
            {medVisibles.length} mediciones en esta capa ({mediciones.length} en total).
            {fusion.r && <> Sesgo del modelo {fmt(fusion.r.sesgo_dB)} dB · RMSE del modelo {fmt(fusion.r.rmseModelo_dB)} dB → fusionado (validación dejando uno fuera) {fmt(fusion.r.rmseFusionLOO_dB)} dB · {fusion.r.metodo === 'kriging' ? `kriging, alcance ${fmt(fusion.r.variograma!.alcance_m)} m, nugget ${fmt(fusion.r.variograma!.nugget)} dB²` : 'IDW'}.</>}
          </p>
        </div>

        {RF_JUNTAS_FDTD && (
          <PanelJuntas juntas={juntas} setJuntas={setJuntas} activas={juntasActivas} setActivas={setJuntasActivas} paredes={paredes} esc={esc}
            techo_m={techo} f_MHz={campo?.f_MHz ?? null} resultado={campos[visible]?.juntas} tope_dB={tope} onEjemplo={() => setJuntas(juntasEjemploCuartoI131())} />
        )}

        {RF_SIONNA_MEDICIONES && (
          <PanelSionnaMediciones campo={campo} nivel={nivelMostrado} onUsarMediciones={(m) => setMediciones(m)}
            limites_m={huella ? { x0: huella.x0 * esc, y0: huella.y0 * esc, x1: huella.x1 * esc, y1: huella.y1 * esc } : null}
            escena={() => {
              const primero = activos.map((id) => campos[id]?.campo).find((c): c is Campo3D => !!c);
              if (!primero) return null;
              const losaB = losa > 0 ? { capas: [{ material: 'concreto', espesor_mm: losa }] } : null;
              return escenaParaSionna({
                nombre: plano.name ?? 'Plano', paredes, escala_m_px: esc, campo: primero,
                envolvente: { techo_m: techo, losaTecho: losaB, losaPiso: losaB },
                emisores: activos.map((id) => SERVICIOS_RF.find((x) => x.id === id)).filter((x): x is ServicioRF => !!x).map((sv) => ({
                  servicio: sv, f_MHz: sv.grupo === 'das' ? BANDAS_DAS_MHZ[bandaDAS] : undefined,
                  interior: sv.tipoEmisor === 'interior' ? emisorInterior(sv) : null, exterior: sv.tipoEmisor === 'exterior' ? emisorExterior(sv) : null,
                })),
                juntas: RF_JUNTAS_FDTD && juntasActivas ? juntas : undefined,
              });
            }} />
        )}

        <details className="text-[10px]" open data-testid="rf3d-tabla-materiales">
          <summary className="text-[11px] font-semibold cursor-pointer">Atenuación por material y banda (dB, incidencia normal; * extrapolado fuera del rango de ITU-R P.2040-3; F = tope de fuga)</summary>
          <table className="w-full mt-1">
            <thead><tr className="text-left text-slate-500"><th>Muro</th>{tabla[0]?.celdas.map((c) => <th key={c.servicio}>{c.f_MHz}</th>)}</tr></thead>
            <tbody>
              {tabla.map((f) => (
                <tr key={f.muro} className="border-t"><td className="pr-2">{f.nombre}</td>{f.celdas.map((c) => <td key={c.servicio}>{c.perdida_dB.toFixed(1)}{c.limitadaPorFuga ? ' F' : ''}{c.extrapolado ? '*' : ''}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </details>

        {paredes.length > 0 && (
          <details className="text-[10px]">
            <summary className="text-[11px] font-semibold cursor-pointer">Muros del plano ({paredes.length}): material y espesor RF</summary>
            <table className="w-full mt-1">
              <thead><tr className="text-left text-slate-500"><th>Muro</th><th>Material RF</th><th>Espesor (mm)</th><th>Origen</th><th>Pérdida a {campo?.f_MHz ?? '—'} MHz (dB)</th></tr></thead>
              <tbody>
                {paredes.map((w) => {
                  const capa = w.barrera.capas[0];
                  const p = campo?.perdidasPared[w.id];
                  return (
                    <tr key={w.id} className="border-t">
                      <td className="pr-2">{w.nombre}</td>
                      <td>
                        <select aria-label={`Material RF 3D de ${w.nombre}`} className="border rounded px-1" value={capa?.material}
                          onChange={(e) => setAjustes((a) => ({ ...a, [w.id]: { material: e.target.value, espesor_mm: capa?.espesor_mm ?? 150 } }))}>
                          {Object.values(MATERIALES_RF).map((mat) => <option key={mat.id} value={mat.id}>{mat.nombre}</option>)}
                        </select>
                      </td>
                      <td><input aria-label={`Espesor RF 3D de ${w.nombre}`} type="number" className="border rounded px-1 w-20" value={Math.round((capa?.espesor_mm ?? 0) * 100) / 100}
                        onChange={(e) => setAjustes((a) => ({ ...a, [w.id]: { material: capa?.material ?? 'concreto', espesor_mm: Number(e.target.value) || 0 } }))} /></td>
                      <td className={w.origenEspesor === 'supuesto' ? 'text-amber-700' : ''}>{w.origenEspesor}</td>
                      <td>{p ? `${fmt(p.total_dB)}${p.limitadaPorFuga ? ' (fuga)' : ''}` : '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </details>
        )}
      </DialogContent>
    </Dialog>
  );
}
