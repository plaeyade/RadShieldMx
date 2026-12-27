/**
 * Panel «Efectos de la radiación en la electrónica» por tipo de sala (bandera VITE_ELECTRONICA_SALAS): carga de trabajo
 * editable con su nivel de evidencia, fuentes y espectro, tabla por equipo (TID, neutrones/NIEL, SEU, señal RF, semáforo
 * combinado y recomendación), calibración con la cámara de ionización del sitio, calculadora AAPM TG-203 e importación
 * de la carga desde CURIE o el inventario (agregados k ≥ 5). Cálculo: usoEfectosSala.ts. Docs: docs/ELECTRONICA-SALAS.md.
 */
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { COLOR_ESTADO_RF, COLOR_SEMAFORO, type EstadoRF, type Semaforo } from '@/lib/rf/electronicaTID';
import { NOMBRES_SALA, ORDEN_SALAS, TEXTO_EVIDENCIA, UMBRALES_SALAS, type TipoSala } from '@/lib/rf/efectosSalas';
import { fmtGy } from './usoElectronicaTID';
import type { EstadoSala } from './usoEfectosSala';

export function SelectorSala({ sala, onChange }: { sala: TipoSala; onChange: (s: TipoSala) => void }) {
  return (
    <label className="flex items-center gap-1">
      <span className="font-semibold">Tipo de sala:</span>
      <select data-testid="efx-sala" className="border rounded px-1 h-7 text-xs bg-transparent dark:border-slate-600" value={sala} onChange={(ev) => onChange(ev.target.value as TipoSala)}>
        {ORDEN_SALAS.map((s) => <option key={s} value={s}>{NOMBRES_SALA[s]}</option>)}
      </select>
    </label>
  );
}

const Punto = ({ c }: { c: string }) => <span className="inline-block w-2.5 h-2.5 rounded-full align-middle mr-1" style={{ background: c }} />;
const SEM_TXT: Record<Semaforo, string> = { verde: 'verde', ambar: 'ámbar', rojo: 'rojo' };
const ESTADO_RF_TXT: Record<EstadoRF, string> = { buena: 'buena', marginal: 'marginal', 'sin-servicio': 'sin servicio', 'sin-capa': 'capa no activa' };
const UBIC: Record<string, string> = { sala: 'en la sala', paciente: 'en el paciente', fuera: 'fuera (pasillo / consola)' };
const fmtN = (v: number) => (v > 0 ? v.toExponential(1) : '—');
const fmtSEU = (v: number) => (v <= 0 ? '—' : v < 0.01 ? '< 0.01' : v < 10 ? v.toFixed(2) : v.toFixed(0));

function Num({ id, etiqueta, valor, onChange, paso = 1, titulo }: { id: string; etiqueta: string; valor: number; onChange: (v: number) => void; paso?: number; titulo?: string }) {
  return (
    <div className="space-y-0.5" title={titulo}>
      <Label htmlFor={id} className="text-[10px] text-slate-600 dark:text-slate-300">{etiqueta}</Label>
      <Input id={id} data-testid={id} type="number" step={paso} min={0} value={valor} className="h-7 text-xs"
        onChange={(ev) => { const v = Number(ev.target.value); if (Number.isFinite(v)) onChange(Math.max(0, v)); }} />
    </div>
  );
}

export function PanelEfectosSala({ s, esc }: { s: EstadoSala; esc: number }) {
  const d = s.def;
  if (!d) return null;
  const rojos = s.resultados.filter((r) => r.combinado === 'rojo').length;
  const med = s.medicion;
  const fuenteCal = s.fuentes.find((f) => f.id === med?.fuenteId) ?? s.fuentes.find((f) => f.tasa1m_uGy_h || f.porEvento1m_uGy);
  return (
    <div className="border rounded p-2 space-y-2 dark:border-slate-700" data-testid="efx-panel">
      <p className="text-[11px] font-semibold">Efectos de la radiación en la electrónica — {d.nombre}: dosis (TID), neutrones (NIEL, SEU) y señal RF</p>
      <p className="text-[10px] text-amber-700 dark:text-amber-400" role="note" data-testid="efx-beta">
        Beta · no validado: estimación sin calibrar con dosímetros (TLD/OSL) ni revisada por un físico médico. No entra al cálculo del blindaje.
      </p>
      <div className="grid md:grid-cols-3 gap-2 text-[10px] text-slate-600 dark:text-slate-300" data-testid="efx-resumen">
        <p><span className="font-semibold">Fuentes y espectro:</span> {d.espectro}</p>
        <p><span className="font-semibold">Neutrones:</span> {d.neutrones}</p>
        <p><span className="font-semibold">Activación:</span> {d.activacion}</p>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-6 gap-2" data-testid="efx-carga">
        {d.carga.map((c) => (
          <Num key={c.clave} id={`efx-c-${c.clave}`} etiqueta={c.etiqueta} valor={s.carga[c.clave]} paso={c.paso ?? 1}
            titulo={`${TEXTO_EVIDENCIA[c.evidencia]}${c.ref ? ` — ${c.ref}` : ''}`} onChange={(v) => s.setCarga(c.clave, v)} />
        ))}
        <Num id="efx-vida" etiqueta="Vida útil (años)" valor={s.vida} onChange={(v) => s.setVida(Math.max(1, v))} />
        {s.referencia && <>
          <Num id="efx-rx" etiqueta={`${d.etiquetaRef} x (m)`} valor={+(s.referencia.x * esc).toFixed(2)} paso={0.1} onChange={(v) => s.setRefMod({ x_m: v, y_m: s.referencia!.y * esc })} />
          <Num id="efx-ry" etiqueta={`${d.etiquetaRef} y (m)`} valor={+(s.referencia.y * esc).toFixed(2)} paso={0.1} onChange={(v) => s.setRefMod({ x_m: s.referencia!.x * esc, y_m: v })} />
        </>}
        <label className="flex items-end gap-1 text-[10px]"><input type="checkbox" checked={s.incluirFuera} onChange={(ev) => s.setIncluirFuera(ev.target.checked)} data-testid="efx-incluir-fuera" /> equipos fuera de la sala</label>
      </div>

      <table className="w-full text-[10px]" data-testid="efx-fuentes">
        <thead><tr className="text-left text-slate-500 dark:text-slate-400"><th>Fuente</th><th>Espectro</th><th>Kerma a 1 m (Gy/año)</th><th>Si/aire</th><th>Neutrones/año</th><th>Blindaje propio</th><th>Calibración</th><th>Evidencia</th></tr></thead>
        <tbody>
          {s.fuentes.map((f) => (
            <tr key={f.id} className="border-t dark:border-slate-700" data-testid={`efx-fuente-${f.id}`}>
              <td>{f.nombre}{f.residual ? ' (residual)' : ''}</td><td>{f.espectro}</td><td>{f.K1m_Gy_anio > 0 ? fmtGy(f.K1m_Gy_anio) : '—'}</td>
              <td>{f.siSobreAire.toFixed(2)}</td><td>{fmtN(f.neutrones_anio ?? 0)}</td>
              <td>{f.transmisionLocal !== undefined && f.transmisionLocal < 1 ? `×${f.transmisionLocal.toExponential(1)}` : '—'}</td>
              <td>{s.calibracion[f.id] ? `k = ${s.calibracion[f.id].toFixed(2)}` : '—'}</td>
              <td title={f.ref}>{TEXTO_EVIDENCIA[f.evidencia]}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <p className="text-[10px] text-slate-600 dark:text-slate-300" data-testid="efx-nota">
        {s.resultados.length} equipos, {rojos} en rojo · superficie interior {s.superficie.toFixed(0)} m² (término de sala de neutrones) ·
        Gy(Si) = kerma en aire × (μen/ρ)Si/aire (NIST): a baja energía (CT, fluoroscopia, mastografía) el silicio absorbe 5–7 veces más que el aire.
      </p>

      <div className="overflow-x-auto">
        <table className="w-full text-[10px]" data-testid="efx-tabla">
          <thead><tr className="text-left text-slate-500 dark:text-slate-400">
            <th>Equipo</th><th>Ubicación</th><th>x / y / z (m)</th><th>d (m)</th><th>Gy(Si)/año</th><th>En {s.vida} años</th><th>Más sensible a TID</th><th>TID</th>
            <th>n/cm²/año</th><th>NIEL</th><th>SEU/año</th><th>Enlace RF</th><th>Nivel</th><th>Señal</th><th>Semáforo combinado</th><th>Recomendación</th>
          </tr></thead>
          <tbody>
            {s.resultados.map((r) => {
              const q = r.equipo, ev = r.evaluacion;
              const clave = `${d.id}:${q.id}`;
              const cur = { x_m: +(q.x * esc).toFixed(2), y_m: +(q.y * esc).toFixed(2), z_m: q.z };
              const setPos = (k: keyof typeof cur) => (e: React.ChangeEvent<HTMLInputElement>) => {
                const v = Number(e.target.value); if (Number.isFinite(v)) s.setPosMod((m) => ({ ...m, [clave]: { ...cur, [k]: v } }));
              };
              return (
                <tr key={q.id} className="border-t align-top dark:border-slate-700" data-testid={`efx-fila-${q.id}`}>
                  <td className="pr-1" title={q.nota}>{q.nombre}</td>
                  <td>{UBIC[q.ubicacion]}{q.dentroDe ? ' (dentro del blindaje)' : ''}</td>
                  <td className="whitespace-nowrap">{(['x_m', 'y_m', 'z_m'] as const).map((k) => <input key={k} aria-label={`${k[0]} de ${q.nombre}`} type="number" step={0.1} value={cur[k]} onChange={setPos(k)} className="border rounded w-12 px-0.5 mr-0.5 bg-transparent dark:border-slate-600" />)}</td>
                  <td>{r.distancia_m.toFixed(2)}</td>
                  <td className="font-semibold">{fmtGy(r.dosisAnual_Gy)}</td>
                  <td>{fmtGy(ev.dosisVida_Gy)}</td>
                  <td title={ev.limitanteTID.fuente}>{ev.limitanteTID.nombre} ({ev.limitanteTID.inicio_Gy} Gy)</td>
                  <td><Punto c={COLOR_SEMAFORO[ev.semTID]} />{SEM_TXT[ev.semTID]} ({Math.round(ev.fraccionTID * 100)} %)</td>
                  <td>{fmtN(r.fluenciaAnual_n)}</td>
                  <td title={ev.limitanteNIEL ? `${ev.limitanteNIEL.nombre}: inicio ${ev.limitanteNIEL.inicioNIEL_n_cm2.toExponential(0)} n/cm²` : undefined}><Punto c={COLOR_SEMAFORO[ev.semNIEL]} />{SEM_TXT[ev.semNIEL]}</td>
                  <td><Punto c={COLOR_SEMAFORO[ev.semSEU]} />{fmtSEU(ev.seu_anio)}</td>
                  <td>{r.servicio?.nombre ?? q.servicioRF}{q.requiereRF ? ' (la necesita)' : ''}</td>
                  <td>{r.nivel_dBm != null && Number.isFinite(r.nivel_dBm) ? `${r.nivel_dBm.toFixed(0)} dBm` : '—'}</td>
                  <td><Punto c={COLOR_ESTADO_RF[r.estadoRF]} />{ESTADO_RF_TXT[r.estadoRF]}</td>
                  <td className="font-semibold" data-testid={`efx-comb-${q.id}`}><Punto c={COLOR_SEMAFORO[r.combinado]} />{SEM_TXT[r.combinado]}</td>
                  <td className="min-w-[14rem]">{r.recomendaciones.join(' ')}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="grid md:grid-cols-2 gap-2">
        <div className="border rounded p-1.5 space-y-1 dark:border-slate-700" data-testid="efx-calibracion">
          <p className="text-[10px] font-semibold">Calibrar con la cámara de ionización del sitio (calibrada)</p>
          {fuenteCal ? (
            <div className="flex flex-wrap items-end gap-2 text-[10px]">
              <select aria-label="Fuente a calibrar" className="border rounded h-7 bg-transparent dark:border-slate-600" value={fuenteCal.id}
                onChange={(ev) => s.setMedicion({ fuenteId: ev.target.value, modo: med?.modo ?? 'tasa', valor_uGy: med?.valor_uGy ?? 0, d_m: med?.d_m ?? 1 })}>
                {s.fuentes.filter((f) => f.tasa1m_uGy_h || f.porEvento1m_uGy).map((f) => <option key={f.id} value={f.id}>{f.nombre}</option>)}
              </select>
              <select aria-label="Modo de medición" data-testid="efx-cal-modo" className="border rounded h-7 bg-transparent dark:border-slate-600" value={med?.modo ?? (fuenteCal.tasa1m_uGy_h ? 'tasa' : 'evento')}
                onChange={(ev) => s.setMedicion({ fuenteId: fuenteCal.id, modo: ev.target.value as 'tasa' | 'evento', valor_uGy: med?.valor_uGy ?? 0, d_m: med?.d_m ?? 1 })}>
                {fuenteCal.tasa1m_uGy_h ? <option value="tasa">tasa (µGy/h, fuente o haz activo)</option> : null}
                {fuenteCal.porEvento1m_uGy ? <option value="evento">integrado (µGy por paciente / procedimiento)</option> : null}
              </select>
              <Num id="efx-cal-valor" etiqueta="Medido (µGy o µGy/h)" valor={med?.valor_uGy ?? 0} paso={1}
                onChange={(v) => s.setMedicion({ fuenteId: fuenteCal.id, modo: med?.modo ?? (fuenteCal.tasa1m_uGy_h ? 'tasa' : 'evento'), valor_uGy: v, d_m: med?.d_m ?? 1 })} />
              <Num id="efx-cal-d" etiqueta="Distancia (m)" valor={med?.d_m ?? 1} paso={0.1}
                onChange={(v) => s.setMedicion({ fuenteId: fuenteCal.id, modo: med?.modo ?? (fuenteCal.tasa1m_uGy_h ? 'tasa' : 'evento'), valor_uGy: med?.valor_uGy ?? 0, d_m: v })} />
              <span data-testid="efx-cal-k">{Object.keys(s.calibracion).length ? `k = ${Object.values(s.calibracion)[0].toFixed(2)} aplicado` : 'sin calibrar (valores por omisión)'}</span>
            </div>
          ) : <p className="text-[10px]">Esta sala no tiene una fuente calibrable (sólo neutrones).</p>}
          <p className="text-[10px] text-slate-500 dark:text-slate-400">Medir dentro de la sala, sin blindaje entre la fuente y la cámara, con su factor de calibración vigente. Los neutrones no se calibran con la cámara: usar el detector de neutrones del plan de sitio.</p>
        </div>
        <div className="border rounded p-1.5 space-y-1 dark:border-slate-700" data-testid="efx-curie">
          <p className="text-[10px] font-semibold">Carga de trabajo desde CURIE / inventario (sólo agregados, k ≥ 5)</p>
          <input type="file" accept=".json" aria-label="Importar carga (gamma.carga-sala.v1)" data-testid="efx-curie-archivo" className="text-[10px]"
            onChange={(ev) => { const f = ev.target.files?.[0]; if (f) void s.importar(f); }} />
          {s.mensajeCarga.map((m, i) => <p key={i} className="text-[10px]" data-testid="efx-curie-msg">{m}</p>)}
          {d.tg203 && (
            <div className="border-t pt-1 dark:border-slate-700" data-testid="efx-tg203">
              <p className="text-[10px] font-semibold">Paciente con marcapasos / DAI (AAPM TG-203)</p>
              <div className="flex flex-wrap items-end gap-2 text-[10px]">
                <Num id="efx-tg203-dosis" etiqueta="Dosis acumulada al dispositivo (Gy, del plan)" valor={s.tg203.dosis_Gy} paso={0.5} onChange={(v) => s.setTg203((x) => ({ ...x, dosis_Gy: v }))} />
                <label className="flex items-center gap-1"><input type="checkbox" checked={s.tg203.dependiente} onChange={(ev) => s.setTg203((x) => ({ ...x, dependiente: ev.target.checked }))} /> dependiente del marcapasos</label>
                <span data-testid="efx-tg203-cat">Riesgo {s.categoria}{s.conNeutrones ? ' (hay neutrones en esta sala)' : ''}</span>
              </div>
              <p className="text-[10px] text-slate-500 dark:text-slate-400">{UMBRALES_SALAS.cied.efecto}. La dosis al dispositivo la da el plan de tratamiento, no este mapa.</p>
            </div>
          )}
        </div>
      </div>
      <p className="text-[10px] text-slate-500 dark:text-slate-400">
        Orden de magnitud para ubicar equipos. Semáforo: TID y NIEL como en el cuarto de I-131 (verde &lt; 10 % del inicio en la vida útil, ámbar 10–100 %, rojo lo supera);
        SEU verde &lt; 0.1/año, ámbar 0.1–10, rojo ≥ 10. El combinado sube un nivel si el equipo necesita la red inalámbrica y no tiene señal.
        Validar con la cámara de ionización (arriba) y con OSL/TLD pegado al equipo (docs/ELECTRONICA-SALAS.md).
      </p>
    </div>
  );
}
