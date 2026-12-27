/**
 * Electrónica en el cuarto de I-131 (bandera VITE_ELECTRONICA_TID_3D, apagada por omisión) dentro del Mapa RF 3D:
 * tabla con semáforo de dosis y conectividad, leyenda logarítmica y selector del búnker «Esquemático / Real» con la
 * importación del cuarto. El cálculo está en usoElectronicaTID.ts. Docs: docs/ELECTRONICA-TID-3D.md.
 */
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  COLOR_ESTADO_RF, COLOR_SEMAFORO, ESCALA_LOG_TID, colorLog, marcasLeyendaTID, semividaEfectiva_h, type EstadoRF, type ParametrosTID,
} from '@/lib/rf/electronicaTID';
import { urlOcct, urlWebIfc, type AjusteModelo } from '@/lib/medical3D/importarBunkerReal';
import { fmtGy, type EstadoBunker, type EstadoTID, type ResultadoConRF } from './usoElectronicaTID';

// ───────────────────────────── Leyenda ─────────────────────────────

export function LeyendaTID({ conRF }: { conRF: boolean }) {
  const marcas = marcasLeyendaTID();
  const grad = Array.from({ length: 11 }, (_, i) => { const [r, g, b] = colorLog(i / 10); return `rgb(${r},${g},${b}) ${i * 10}%`; }).join(',');
  return (
    <div className="text-[10px] text-slate-600 dark:text-slate-300 space-y-0.5" data-testid="tid-leyenda">
      <div className="flex items-center gap-2">
        <span className="font-semibold">Dosis (Gy(Si)/año), escala log</span>
        <div className="relative h-3 flex-1 rounded" style={{ background: `linear-gradient(to right, ${grad})` }} />
      </div>
      <div className="relative h-3 ml-[11.5rem] mr-0">
        {marcas.map((m) => <span key={m.v} className="absolute -translate-x-1/2" style={{ left: `${m.t * 100}%` }}>{m.etiqueta}</span>)}
      </div>
      <p>
        Recortada a {fmtGy(ESCALA_LOG_TID.min_Gy)}–{fmtGy(ESCALA_LOG_TID.max_Gy)}. Equipo:
        <span className="inline-block w-2.5 h-2.5 rounded-full mx-1 align-middle" style={{ background: COLOR_SEMAFORO.verde }} />verde &lt; 10 % de la dosis de inicio del componente más sensible en su vida útil ·
        <span className="inline-block w-2.5 h-2.5 rounded-full mx-1 align-middle" style={{ background: COLOR_SEMAFORO.ambar }} />ámbar 10–100 % ·
        <span className="inline-block w-2.5 h-2.5 rounded-full mx-1 align-middle" style={{ background: COLOR_SEMAFORO.rojo }} />rojo la supera.
        {conRF && <> RF: rayado = sin servicio de la capa mostrada; línea blanca = umbral. Anillo del equipo:
          <span className="inline-block w-2.5 h-2.5 rounded-full mx-1 align-middle" style={{ background: COLOR_ESTADO_RF.buena }} />buena
          <span className="inline-block w-2.5 h-2.5 rounded-full mx-1 align-middle" style={{ background: COLOR_ESTADO_RF.marginal }} />marginal
          <span className="inline-block w-2.5 h-2.5 rounded-full mx-1 align-middle" style={{ background: COLOR_ESTADO_RF['sin-servicio'] }} />sin servicio.</>}
      </p>
    </div>
  );
}

// ───────────────────────────── Tabla y parámetros ─────────────────────────────

function Num({ id, etiqueta, valor, onChange, paso = 1, min }: { id: string; etiqueta: string; valor: number; onChange: (v: number) => void; paso?: number; min?: number }) {
  return (
    <div className="space-y-0.5">
      <Label htmlFor={id} className="text-[10px] text-slate-600 dark:text-slate-300">{etiqueta}</Label>
      <Input id={id} data-testid={id} type="number" step={paso} min={min} value={valor} className="h-7 text-xs"
        onChange={(ev) => { const v = Number(ev.target.value); if (Number.isFinite(v)) onChange(min !== undefined ? Math.max(min, v) : v); }} />
    </div>
  );
}

const UBICACION: Record<string, string> = { cuarto: 'en el cuarto (todo el año)', paciente: 'en el paciente', pasillo: 'fijo, pasillo' };
const ESTADO_RF_TXT: Record<EstadoRF, string> = { buena: 'buena', marginal: 'marginal', 'sin-servicio': 'sin servicio', 'sin-capa': 'capa no activa' };

export function PanelElectronicaTID({ t, esc }: { t: EstadoTID; esc: number }) {
  const { params: P, setParams } = t;
  const set = (k: keyof ParametrosTID) => (v: number) => setParams((x) => ({ ...x, [k]: v }));
  const Tef = semividaEfectiva_h(P.t12Fisico_h, t.soloFisico ? Infinity : P.t12Biologico_h);
  const rojos = t.resultados.filter((r) => r.evaluacion.semaforo === 'rojo').length;
  return (
    <div className="border rounded p-2 space-y-2 dark:border-slate-700" data-testid="tid-panel">
      <p className="text-[11px] font-semibold">Electrónica en el cuarto: dosis acumulada (TID) por el paciente con I-131 y conectividad RF</p>
      <p className="text-[10px] text-amber-700 dark:text-amber-400" role="note" data-testid="tid-beta">
        Beta · no validado: estimación sin calibrar con dosímetros (TLD/OSL) ni revisada por un físico médico. No entra al cálculo del blindaje.
      </p>
      <div className="grid grid-cols-3 md:grid-cols-10 gap-2">
        <Num id="tid-a0" etiqueta="Actividad (GBq)" valor={+(P.A0_MBq / 1000).toFixed(2)} onChange={(v) => set('A0_MBq')(v * 1000)} paso={0.1} min={0} />
        <Num id="tid-pacientes" etiqueta="Pacientes/año" valor={P.pacientesAnio} onChange={set('pacientesAnio')} min={0} />
        <Num id="tid-estancia" etiqueta="Estancia (h)" valor={P.estancia_h} onChange={set('estancia_h')} paso={6} min={0} />
        <Num id="tid-tbio" etiqueta="T½ biológica (h)" valor={P.t12Biologico_h} onChange={set('t12Biologico_h')} paso={1} min={0.1} />
        <Num id="tid-cuerpo" etiqueta="Autoatenuación cuerpo" valor={P.factorCuerpo} onChange={(v) => set('factorCuerpo')(Math.min(1, v))} paso={0.05} min={0} />
        <Num id="tid-vida" etiqueta="Vida útil (años)" valor={P.vidaUtil_anios} onChange={set('vidaUtil_anios')} min={1} />
        {t.paciente && <>
          <Num id="tid-px" etiqueta="Paciente / cama x (m)" valor={+(t.paciente.x * esc).toFixed(2)} onChange={(v) => t.setPacienteMod({ x_m: v, y_m: t.paciente!.y * esc })} paso={0.1} />
          <Num id="tid-py" etiqueta="Paciente / cama y (m)" valor={+(t.paciente.y * esc).toFixed(2)} onChange={(v) => t.setPacienteMod({ x_m: t.paciente!.x * esc, y_m: v })} paso={0.1} />
        </>}
        <Num id="tid-pz" etiqueta="Altura del torso (m)" valor={P.zPaciente_m} onChange={set('zPaciente_m')} paso={0.05} min={0} />
        <div className="flex flex-col justify-end gap-0.5 text-[10px]">
          <label className="flex items-center gap-1"><input type="checkbox" checked={t.soloFisico} onChange={(ev) => t.setSoloFisico(ev.target.checked)} data-testid="tid-solo-fisico" /> sólo físico</label>
          <label className="flex items-center gap-1"><input type="checkbox" checked={t.incluirPaciente} onChange={(ev) => t.setIncluirPaciente(ev.target.checked)} data-testid="tid-incluir-paciente" /> equipos en el paciente</label>
        </div>
      </div>
      <p className="text-[10px] text-slate-600 dark:text-slate-300">
        Γ = {P.gamma_uGy_m2_MBq_h} µGy·m²/(MBq·h) · T½ física {(P.t12Fisico_h / 24).toFixed(2)} d · T½ efectiva {Tef.toFixed(1)} h ·
        {' '}{t.barreras.length} muros al motor de dosis con las capas del mapa RF · Gy(Si) ≈ Gy(aire) a 364 keV ·
        {' '}{t.resultados.length} equipos, {rojos} en rojo.
      </p>
      <table className="w-full text-[10px]" data-testid="tid-tabla">
        <thead><tr className="text-left text-slate-500 dark:text-slate-400">
          <th>Equipo</th><th>Ubicación</th><th>x / y / z (m)</th><th>d (m)</th><th>Blindaje</th><th>Gy/año</th><th>En {P.vidaUtil_anios} años</th>
          <th>Componente más sensible (inicio)</th><th>Semáforo</th><th>Años hasta inicio</th><th>Enlace RF</th><th>Nivel</th><th>Conectividad</th>
        </tr></thead>
        <tbody>
          {(t.resultados as ResultadoConRF[]).map((r) => {
            const q = r.equipo;
            const cur = { x_m: +(q.x * esc).toFixed(2), y_m: +(q.y * esc).toFixed(2), z_m: q.z };
            const setPos = (k: keyof typeof cur) => (ev: React.ChangeEvent<HTMLInputElement>) => {
              const v = Number(ev.target.value); if (Number.isFinite(v)) t.setPosMod((m) => ({ ...m, [q.id]: { ...cur, [k]: v } }));
            };
            return (
              <tr key={q.id} className="border-t dark:border-slate-700" data-testid={`tid-fila-${q.id}`}>
                <td className="pr-1">{q.nombre}</td>
                <td>{UBICACION[q.ubicacion]}</td>
                <td className="whitespace-nowrap">
                  {(['x_m', 'y_m', 'z_m'] as const).map((k) => <input key={k} aria-label={`${k[0]} de ${q.nombre}`} type="number" step={0.1} value={cur[k]} onChange={setPos(k)} className="border rounded w-12 px-0.5 mr-0.5 bg-transparent dark:border-slate-600" />)}
                </td>
                <td>{r.distancia_m.toFixed(2)}</td>
                <td>{r.transmision < 0.999 ? `×${r.transmision.toExponential(1)}` : '—'}</td>
                <td className="font-semibold">{fmtGy(r.dosisAnual_Gy)}</td>
                <td>{fmtGy(r.evaluacion.dosisVida_Gy)}</td>
                <td>{r.evaluacion.limitante.nombre} ({r.evaluacion.limitante.inicio_Gy} Gy)</td>
                <td><span className="inline-block w-2.5 h-2.5 rounded-full align-middle mr-1" style={{ background: COLOR_SEMAFORO[r.evaluacion.semaforo] }} />{r.evaluacion.semaforo} ({Math.round(r.evaluacion.fraccionInicio * 100)} %)</td>
                <td>{Number.isFinite(r.evaluacion.aniosHastaInicio) ? (r.evaluacion.aniosHastaInicio >= 1000 ? '> 1000' : r.evaluacion.aniosHastaInicio.toFixed(1)) : '∞'}</td>
                <td>{r.servicio?.nombre ?? q.servicioRF}</td>
                <td>{r.nivel_dBm != null && Number.isFinite(r.nivel_dBm) ? `${r.nivel_dBm.toFixed(0)} dBm` : '—'}</td>
                <td><span className="inline-block w-2.5 h-2.5 rounded-full align-middle mr-1" style={{ background: COLOR_ESTADO_RF[r.estadoRF] }} />{ESTADO_RF_TXT[r.estadoRF]}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="text-[10px] text-slate-500 dark:text-slate-400">
        Orden de magnitud para ubicar equipos, no una garantía: los umbrales son el extremo bajo de lo publicado para
        electrónica comercial (sensores de imagen y flash, los más sensibles; baterías, las menos). Validar con un
        dosímetro TLD/OSL pegado a cada equipo (docs/ELECTRONICA-TID-3D.md §5). La pulsera y el oxímetro van con el
        paciente: su dosis depende de cuánto tiempo los use y no del cuarto.
      </p>
    </div>
  );
}

export function PanelBunkerReal({ b, estadoEscena, nGlb, nProcedurales = 0 }: { b: EstadoBunker; estadoEscena: string; nGlb: number; nProcedurales?: number }) {
  const setA = (k: keyof AjusteModelo) => (ev: React.ChangeEvent<HTMLInputElement>) => { const v = Number(ev.target.value); if (Number.isFinite(v)) b.setAjuste((a) => ({ ...a, [k]: v })); };
  return (
    <div className="flex flex-wrap items-center gap-2 text-[10px]" data-testid="bunker-modo">
      <span className="font-semibold text-[11px]">Búnker</span>
      <label className="flex items-center gap-1"><input type="radio" checked={b.modo === 'esquematico'} onChange={() => b.setModo('esquematico')} data-testid="bunker-esquematico" /> Esquemático (cajas)</label>
      <label className="flex items-center gap-1"><input type="radio" checked={b.modo === 'real'} onChange={() => b.setModo('real')} data-testid="bunker-real" /> Real (geometría + modelos 3D)</label>
      {b.modo === 'real' && <>
        <input type="file" accept=".glb,.gltf,.ifc,.step,.stp" aria-label="Importar el cuarto (glTF/GLB, IFC, STEP)" data-testid="bunker-archivo" className="w-52"
          onChange={(ev) => { const f = ev.target.files?.[0]; if (f) void b.importar(f); }} />
        {(['escala', 'giro_deg', 'dx_m', 'dy_m', 'dz_m'] as const).map((k) => (
          <label key={k} className="flex items-center gap-0.5">{k.replace('_deg', ' °').replace('_m', ' m')}
            <input type="number" step={k === 'escala' ? 0.01 : k === 'giro_deg' ? 15 : 0.1} value={b.ajuste[k]} onChange={setA(k)} className="border rounded w-14 px-0.5 bg-transparent dark:border-slate-600" data-testid={`bunker-${k}`} />
          </label>
        ))}
        {b.modelo && <button type="button" className="border rounded px-1.5" onClick={() => b.setModelo(null)}>quitar cuarto</button>}
        <label className="flex items-center gap-1" title="Modelos 3D genéricos hechos en código, sin marca ni licencia de terceros (docs/MODELOS-3D-LIBRES.md)">
          <input type="checkbox" checked={b.procedurales} onChange={(ev) => b.setProcedurales(ev.target.checked)} data-testid="bunker-procedurales" /> Modelos genéricos
        </label>
        <span className="text-slate-500 dark:text-slate-400" data-testid="bunker-estado">
          {b.mensaje || (b.modelo ? b.modelo.nombre : 'sin cuarto importado')} · {nGlb} GLB de equipo · {b.procedurales ? `${nProcedurales} modelos genéricos` : 'sin modelos genéricos'} · {estadoEscena}
          {!urlWebIfc() && ' · IFC: falta VITE_WEB_IFC_URL'}{!urlOcct() && ' · STEP: falta VITE_OCCT_IMPORT_URL'}
        </span>
      </>}
    </div>
  );
}

