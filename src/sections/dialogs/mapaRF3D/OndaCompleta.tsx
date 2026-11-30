/**
 * Paneles del Mapa RF 3D detrás de banderas nuevas (apagadas por omisión):
 *  - `PanelJuntas` (VITE_RF_JUNTAS_FDTD): juntas y puertas del cuarto plomado con la tabla FDTD de onda completa.
 *  - `PanelSionnaMediciones` (VITE_RF_SIONNA_MEDICIONES): exportar escena para Sionna RT, comparar su malla (u otra) con
 *    el modelo, e importar el CSV del protocolo de medición.
 * Docs: docs/RF-ONDA-COMPLETA-JUNTAS.md, docs/RF-SIONNA-RT.md, docs/RF-PROTOCOLO-MEDICION.md.
 */
import { useMemo, useState } from 'react';
import { perdidaEquivalenteMuro_dB, sigmaJunta, TABLA_JUNTAS, type JuntaRF, type ResultadoJuntas, type TipoJunta } from '@/lib/rf/fugaJuntas';
import type { Campo3D, ParedRF3D } from '@/lib/rf/campoRF3D';
import { compararMallaConModelo, parsearMallaExterna, type EscenaSionna, type PuntoMalla } from '@/lib/rf/escenaSionna';
import { parsearCSVProtocolo, plantillaMallaPuntos, type ResultadoProtocolo } from '@/lib/rf/medicionesProtocolo';
import type { Medicion } from '@/lib/rf/fusionMediciones';

const fmt = (v: number, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '—');
const exp = (v: number) => (Number.isFinite(v) && v > 0 ? v.toExponential(2) : '—');

function descargarTexto(nombre: string, texto: string, tipo = 'text/plain') {
  if (typeof document === 'undefined' || typeof URL.createObjectURL !== 'function') return;
  const url = URL.createObjectURL(new Blob([texto], { type: `${tipo};charset=utf-8` }));
  const a = document.createElement('a');
  a.href = url; a.download = nombre; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

interface PropsJuntas {
  juntas: JuntaRF[];
  setJuntas: (j: JuntaRF[]) => void;
  activas: boolean;
  setActivas: (v: boolean) => void;
  paredes: readonly ParedRF3D[];
  esc: number;
  techo_m: number;
  f_MHz: number | null;
  resultado?: ResultadoJuntas;
  tope_dB: number;
  onEjemplo: () => void;
}

export function PanelJuntas({ juntas, setJuntas, activas, setActivas, paredes, esc, techo_m, f_MHz, resultado, tope_dB, onEjemplo }: PropsJuntas) {
  const f = (f_MHz ?? 2440) / 1000;
  const editar = (id: string, cambio: Partial<JuntaRF>) => setJuntas(juntas.map((j) => (j.id === id ? { ...j, ...cambio } : j)));
  const muros = useMemo(() => paredes.filter((w) => juntas.some((j) => j.paredId === w.id)).map((w) => {
    const area = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) * esc * (w.altura_m ?? techo_m);
    return { w, area, L: perdidaEquivalenteMuro_dB(juntas.filter((j) => j.paredId === w.id), area, f) };
  }), [paredes, juntas, esc, techo_m, f]);
  const agregar = () => {
    const w = paredes[0];
    if (!w) return;
    setJuntas([...juntas, { id: `junta-${Date.now()}`, nombre: 'Junta nueva', paredId: w.id, tipo: 'rendija', a_m: 0.5, b_m: 0.5, z0_m: 0, z1_m: 2.1, gap_mm: 3, prof_mm: 50 }]);
  };
  return (
    <div className="border rounded p-2 space-y-1.5" data-testid="rf3d-juntas">
      <div className="flex flex-wrap items-center gap-3 text-[11px]">
        <span className="font-semibold">Juntas y puertas (onda completa FDTD, beta)</span>
        <label className="flex items-center gap-1"><input type="checkbox" checked={activas} onChange={(e) => setActivas(e.target.checked)} data-testid="rf3d-juntas-activas" /> sumar la fuga por juntas al mapa</label>
        <button type="button" className="border rounded px-2" onClick={onEjemplo}>juntas del cuarto de ejemplo</button>
        <button type="button" className="border rounded px-2" onClick={agregar}>agregar junta</button>
        <span className="text-slate-500 dark:text-slate-400">tabla {TABLA_JUNTAS.generado} · {TABLA_JUNTAS.casos.length} geometrías</span>
      </div>
      <p className="text-[10px] text-slate-600 dark:text-slate-400">
        Cada junta es una fuente local: A_t = σ_w·ℓ (rendija y traslape, FDTD 2D) o el pasacables analítico (guía bajo corte).
        Con juntas explícitas conviene subir el tope de fuga del muro (ahora {tope_dB} dB) a ≥ 90 dB para no contar la fuga dos veces.
      </p>
      <table className="w-full text-[10px]" data-testid="rf3d-juntas-tabla">
        <thead><tr className="text-left text-slate-500"><th>Junta</th><th>Muro</th><th>Tipo</th><th>Gap (mm)</th><th>Prof./traslape/∅ (mm)</th><th>Largo (m)</th><th>σ_w a {fmt(f, 2)} GHz (m/m)</th><th>A_t (m²)</th><th>Nivel incidente (dBm)</th><th /></tr></thead>
        <tbody>
          {juntas.map((j) => {
            const s = sigmaJunta(j, f);
            const largo = Math.hypot(j.b_m - j.a_m, j.z1_m - j.z0_m);
            const param = j.tipo === 'rendija' ? 'prof_mm' : j.tipo === 'traslape' ? 'traslape_mm' : 'diametro_mm';
            return (
              <tr key={j.id} className="border-t">
                <td><input aria-label={`Nombre de ${j.nombre}`} className="border rounded px-1 w-40" value={j.nombre} onChange={(e) => editar(j.id, { nombre: e.target.value })} /></td>
                <td>
                  <select aria-label={`Muro de ${j.nombre}`} className="border rounded px-1 w-28" value={j.paredId} onChange={(e) => editar(j.id, { paredId: e.target.value })}>
                    {paredes.map((w) => <option key={w.id} value={w.id}>{w.nombre}</option>)}
                  </select>
                </td>
                <td>
                  <select aria-label={`Tipo de ${j.nombre}`} className="border rounded px-1" value={j.tipo} onChange={(e) => editar(j.id, { tipo: e.target.value as TipoJunta })}>
                    <option value="rendija">rendija</option><option value="traslape">traslape</option><option value="pasacables">pasacables</option>
                  </select>
                </td>
                <td>{j.tipo === 'pasacables' ? '—' : <input aria-label={`Gap de ${j.nombre}`} type="number" step={0.5} className="border rounded px-1 w-14" value={j.gap_mm} onChange={(e) => editar(j.id, { gap_mm: Math.max(0.1, Number(e.target.value) || 0.1) })} />}</td>
                <td><input aria-label={`Parámetro de ${j.nombre}`} type="number" className="border rounded px-1 w-14" value={(j[param] as number | undefined) ?? ''} onChange={(e) => editar(j.id, { [param]: Math.max(0.1, Number(e.target.value) || 0.1) })} /></td>
                <td>{j.tipo === 'pasacables' ? '—' : fmt(largo, 2)}</td>
                <td>{j.tipo === 'pasacables' ? '—' : `${exp(s.sigmaPorMetro_m)}${s.extrapolado ? ' *' : ''}`}</td>
                <td>{exp(s.area_m2)}</td>
                <td>{fmt(resultado?.incidente[j.id] ?? Number.NaN)}</td>
                <td><button type="button" className="border rounded px-1" aria-label={`Quitar ${j.nombre}`} onClick={() => setJuntas(juntas.filter((x) => x.id !== j.id))}>×</button></td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {muros.length > 0 && (
        <p className="text-[10px]" data-testid="rf3d-juntas-equivalente">
          Pérdida equivalente por fuga (−10·log10 ΣA_t/A_muro) a {fmt(f, 2)} GHz:{' '}
          {muros.map(({ w, area, L }) => <span key={w.id} className="mr-3"><b>{w.nombre}</b> ({fmt(area, 1)} m²): {fmt(L)} dB</span>)}
          {resultado && <> · {resultado.celdasCorregidas} celdas suben ≥ 3 dB por las juntas.</>}
        </p>
      )}
      <p className="text-[10px] text-slate-500 dark:text-slate-400">* fuera del rango de la tabla (gap 1–10 mm, profundidad 2–50 mm, traslape 10–50 mm): se usa el borde. Incidencia normal; polarización promedio.</p>
    </div>
  );
}

interface PropsSionna {
  campo: Campo3D | null;
  nivel: Float32Array | null;
  escena: () => EscenaSionna | null;
  onUsarMediciones: (m: Medicion[]) => void;
  limites_m: { x0: number; y0: number; x1: number; y1: number } | null;
}

export function PanelSionnaMediciones({ campo, nivel, escena, onUsarMediciones, limites_m }: PropsSionna) {
  const [malla, setMalla] = useState<{ puntos: PuntoMalla[]; errores: string[]; fuente: string } | null>(null);
  const [proto, setProto] = useState<ResultadoProtocolo | null>(null);
  const [puerta, setPuerta] = useState<'cerrada' | 'abierta' | 'todas'>('cerrada');
  const [textoProto, setTextoProto] = useState('');
  const comp = useMemo(() => (campo && malla?.puntos.length ? compararMallaConModelo(campo, malla.puntos, nivel ?? campo.nivel) : null), [campo, nivel, malla]);
  const cargarProto = (t: string, p = puerta) => { setTextoProto(t); setProto(parsearCSVProtocolo(t, { puerta: p })); };
  return (
    <div className="border rounded p-2 space-y-1.5" data-testid="rf3d-sionna">
      <p className="text-[11px] font-semibold">Trazado de rayos (Sionna RT) y mediciones del protocolo (beta)</p>
      <div className="flex flex-wrap items-center gap-2 text-[11px]">
        <button type="button" className="border rounded px-2" data-testid="rf3d-exportar-sionna" disabled={!campo}
          onClick={() => { const e = escena(); if (e) descargarTexto('escena_radshield_sionna.json', JSON.stringify(e, null, 1), 'application/json'); }}>
          Exportar escena para Sionna (JSON)
        </button>
        <label className="flex items-center gap-1">Malla externa (CSV de Sionna u otra):
          <input type="file" accept=".csv,text/csv" aria-label="CSV de malla externa" className="text-[10px] w-44"
            onChange={async (e) => { const f = e.target.files?.[0]; if (f) setMalla(parsearMallaExterna(await f.text())); }} />
        </label>
        {malla && <button type="button" className="border rounded px-2" onClick={() => setMalla(null)}>quitar malla</button>}
      </div>
      {malla && (
        <p className="text-[10px]" data-testid="rf3d-sionna-comparacion">
          {malla.fuente && <span className="text-slate-500">{malla.fuente}. </span>}
          {malla.puntos.length} celdas leídas{malla.errores.length ? ` (${malla.errores.length} líneas ignoradas)` : ''}.
          {comp ? <> Capa {comp.servicio}: {comp.n} celdas en la malla del modelo, {comp.nSinSenal} sin rayos · externa − modelo: sesgo {fmt(comp.sesgo_dB)} dB, RMSE {fmt(comp.rmse_dB)} dB, MAE {fmt(comp.mae_dB)} dB, P90 |Δ| {fmt(comp.p90AbsDif_dB)} dB · misma clase de cobertura en {fmt(comp.acuerdoClase * 100, 0)} %.</>
            : ' Sin celdas de la capa mostrada.'}
        </p>
      )}
      <div className="grid md:grid-cols-[1fr_auto] gap-2">
        <textarea aria-label="CSV del protocolo de medición" data-testid="rf3d-protocolo-csv" className="border rounded text-[10px] font-mono p-1 h-14"
          placeholder={'fecha_hora,punto_id,x_m,y_m,z_m,tecnologia,banda,canal,metrica,valor_dBm,equipo,app,orientacion_deg,repeticion,puerta\n2026-12-02T10:00,P001,2.5,2.5,1.0,LTE,28,,RSRP,-98,Teléfono A,app,0,1,cerrada'}
          value={textoProto} onChange={(e) => setTextoProto(e.target.value)} />
        <div className="flex flex-col gap-1 text-[11px]">
          <button type="button" className="border rounded px-2" data-testid="rf3d-protocolo-leer" onClick={() => cargarProto(textoProto)}>Leer protocolo</button>
          <input type="file" accept=".csv,text/csv" aria-label="Archivo CSV del protocolo" className="text-[10px] w-44" onChange={async (e) => { const f = e.target.files?.[0]; if (f) cargarProto(await f.text()); }} />
          <select aria-label="Estado de la puerta" className="border rounded px-1 h-6 text-[10px]" value={puerta} onChange={(e) => { const p = e.target.value as typeof puerta; setPuerta(p); if (textoProto) cargarProto(textoProto, p); }}>
            <option value="cerrada">puerta cerrada (validación)</option><option value="abierta">puerta abierta</option><option value="todas">todas</option>
          </select>
          <button type="button" className="border rounded px-2" disabled={!limites_m} onClick={() => limites_m && descargarTexto('protocolo_malla_puntos.csv', plantillaMallaPuntos(limites_m), 'text/csv')}>Plantilla de malla (CSV)</button>
        </div>
      </div>
      {proto && (
        <div className="text-[10px] space-y-0.5" data-testid="rf3d-protocolo-resumen">
          <p>{proto.filas.length} lecturas válidas → {proto.puntos.length} puntos por servicio (mediana){proto.errores.length ? ` · ${proto.errores.length} filas con error` : ''}.
            {' '}<button type="button" className="border rounded px-1" disabled={!proto.mediciones.length} data-testid="rf3d-protocolo-usar" onClick={() => onUsarMediciones(proto.mediciones)}>usar en la fusión</button></p>
          {proto.avisos.map((a) => <p key={a} className="text-amber-700">{a}</p>)}
          {proto.errores.slice(0, 4).map((a) => <p key={a} className="text-amber-700">{a}</p>)}
        </div>
      )}
    </div>
  );
}
