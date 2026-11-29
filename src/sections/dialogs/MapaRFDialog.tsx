/**
 * Mapa RF (Bluetooth LE 2.4 GHz) — diálogo de la versión 1 (bandera VITE_MAPA_RF, apagada por omisión).
 * Lee el plano del proyecto (no lo modifica) y dibuja el RSSI estimado del dispositivo del paciente, las zonas
 * muertas, los puntos calientes, el gateway sugerido y, opcional, la dosis acumulada en la electrónica.
 * Modelo y fuentes: docs/MAPA-RF.md.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Wifi } from 'lucide-react';
import { useCanvasStore } from '@/stores/canvasStore';
import { MATERIALES_RF } from '@/lib/rf/materialesRF';
import {
  calcularMapaRF, paredesRFDesdePlano, zonaPorOmision, ENLACE_POR_OMISION, DOSIS_ELECTRONICA_POR_OMISION,
  type MapaRF, type ParedRF,
} from '@/lib/rf/mapaRF';
import { UMBRAL_TID } from '@/lib/rf/radiacionYSenal';

interface Props { open: boolean; onOpenChange: (v: boolean) => void }

/** Rampa de color para RSSI: rojo (≤ sensibilidad) → amarillo → verde (≥ sensibilidad + 30 dB). */
function colorRSSI(rssi: number, sens: number): string {
  const t = Math.max(0, Math.min(1, (rssi - sens) / 30));
  const h = 120 * t; // 0 = rojo, 120 = verde
  return `hsla(${h.toFixed(0)}, 85%, 50%, 0.55)`;
}

const dosisMax = (d: Float32Array) => d.reduce((a, b) => Math.max(a, b), 0);

function Campo({ id, etiqueta, valor, onChange, paso = 1 }: { id: string; etiqueta: string; valor: number; onChange: (v: number) => void; paso?: number }) {
  return (
    <div className="space-y-0.5">
      <Label htmlFor={id} className="text-[10px] text-slate-600">{etiqueta}</Label>
      <Input id={id} type="number" step={paso} value={valor} className="h-7 text-xs"
        onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) onChange(v); }} />
    </div>
  );
}

export default function MapaRFDialog({ open, onOpenChange }: Props) {
  const plano = useCanvasStore((s) => s.floorPlan);
  const [ptx, setPtx] = useState(ENLACE_POR_OMISION.ptx_dBm);
  const [sens, setSens] = useState(ENLACE_POR_OMISION.sensibilidad_dBm);
  const [margen, setMargen] = useState(ENLACE_POR_OMISION.margen_dB);
  const [cuerpo, setCuerpo] = useState(ENLACE_POR_OMISION.perdidaCuerpo_dB);
  const [tope, setTope] = useState(ENLACE_POR_OMISION.topeFugaConductor_dB);
  const [nExp, setNExp] = useState(ENLACE_POR_OMISION.n);
  const [celda, setCelda] = useState(0.25);
  const [capaDosis, setCapaDosis] = useState(false);
  const [actividad, setActividad] = useState(DOSIS_ELECTRONICA_POR_OMISION.actividad_MBq);
  const [estancia, setEstancia] = useState(DOSIS_ELECTRONICA_POR_OMISION.estancia_h);
  const [ajustes, setAjustes] = useState<Record<string, { material: string; espesor_mm: number }>>({});
  // El contenido del Dialog se monta en un portal después del primer efecto: con sólo useRef el efecto de dibujo corría
  // con el lienzo aún en null y no volvía a correr hasta cambiar un parámetro (mapa en blanco al abrir). La ref de
  // callback avisa con `lienzoMontado` para redibujar en cuanto el <canvas> existe.
  const lienzo = useRef<HTMLCanvasElement | null>(null);
  const [lienzoMontado, setLienzoMontado] = useState(0);
  const refLienzo = useCallback((el: HTMLCanvasElement | null) => {
    lienzo.current = el;
    if (el) setLienzoMontado((n) => n + 1);
  }, []);

  const paredes: ParedRF[] = useMemo(() => paredesRFDesdePlano(plano).map((w) => {
    const a = ajustes[w.id];
    return a ? { ...w, origenEspesor: 'manual', barrera: { capas: [a] } } : w;
  }), [plano, ajustes]);

  const transmisores = useMemo(() => {
    if (plano.sources.length) return plano.sources.map((s) => ({ id: s.id, nombre: s.name, x: s.x, y: s.y }));
    const z = zonaPorOmision(paredes);
    return z.length ? [{ id: 'centro', nombre: 'Centro de la zona', x: (z[0].x + z[2].x) / 2, y: (z[0].y + z[2].y) / 2 }] : [];
  }, [plano.sources, paredes]);

  const resultado = useMemo((): { mapa: MapaRF | null; error: string | null } => {
    if (!paredes.length || !transmisores.length) return { mapa: null, error: 'El plano no tiene muros o fuentes. Dibuja la planta (o carga «Guíame») y vuelve a abrir.' };
    try {
      return {
        mapa: calcularMapaRF(paredes, transmisores, {
          escala_m_px: plano.scale_m_per_pixel, celda_m: celda, zonaControlada: zonaPorOmision(paredes),
          enlace: { ptx_dBm: ptx, sensibilidad_dBm: sens, margen_dB: margen, perdidaCuerpo_dB: cuerpo, topeFugaConductor_dB: tope, n: nExp },
          dosis: capaDosis ? { ...DOSIS_ELECTRONICA_POR_OMISION, actividad_MBq: actividad, estancia_h: estancia } : null,
        }),
        error: null,
      };
    } catch (e) {
      return { mapa: null, error: (e as Error).message };
    }
  }, [paredes, transmisores, plano.scale_m_per_pixel, celda, ptx, sens, margen, cuerpo, tope, nExp, capaDosis, actividad, estancia]);

  useEffect(() => {
    const cv = lienzo.current, m = resultado.mapa;
    if (!cv || !m) return;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    const ancho = m.nx * m.celda_px, alto = m.ny * m.celda_px;
    const k = Math.min(640 / ancho, 420 / alto);
    const cssW = Math.ceil(ancho * k), cssH = Math.ceil(alto * k);
    // Nitidez en pantallas HiDPI: búfer a devicePixelRatio y dibujo en px CSS.
    const dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
    cv.width = Math.round(cssW * dpr); cv.height = Math.round(cssH * dpr);
    cv.style.width = `${cssW}px`; cv.style.height = `${cssH}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const X = (x: number) => (x - m.x0) * k, Y = (y: number) => (y - m.y0) * k;
    ctx.clearRect(0, 0, cssW, cssH);
    // Bordes de celda en px de dispositivo enteros y sin solape: con colores translúcidos el solape (+0.5) pintaba
    // una rejilla oscura sobre el mapa.
    const borde = (n: number) => Math.round(n * m.celda_px * k * dpr) / dpr;
    for (let j = 0; j < m.ny; j++) for (let i = 0; i < m.nx; i++) {
      const c = j * m.nx + i;
      const x0 = borde(i), x1 = borde(i + 1), y0 = borde(j), y1 = borde(j + 1);
      ctx.fillStyle = m.clase[c] === 0 ? 'rgba(100,116,139,0.55)' : colorRSSI(m.rssiPeor[c], m.enlace.sensibilidad_dBm);
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
      if (m.dosis_Gy && m.dosis_Gy[c] >= UMBRAL_TID.precaucion_Gy) {
        ctx.strokeStyle = 'rgba(147,51,234,0.9)';
        ctx.strokeRect(x0 + 1, y0 + 1, x1 - x0 - 2, y1 - y0 - 2);
      }
    }
    for (const w of paredes) {
      const p = m.perdidasPared[w.id];
      ctx.strokeStyle = p?.limitadaPorFuga ? '#0f172a' : '#475569';
      ctx.lineWidth = p?.limitadaPorFuga ? 3 : 2;
      ctx.beginPath(); ctx.moveTo(X(w.x1), Y(w.y1)); ctx.lineTo(X(w.x2), Y(w.y2)); ctx.stroke();
    }
    const marca = (x: number, y: number, color: string, txt: string) => {
      ctx.fillStyle = color; ctx.beginPath(); ctx.arc(X(x), Y(y), 5, 0, 2 * Math.PI); ctx.fill();
      ctx.fillStyle = '#0f172a'; ctx.font = '10px sans-serif'; ctx.fillText(txt, X(x) + 7, Y(y) - 6);
    };
    for (const t of transmisores) marca(t.x, t.y, '#dc2626', 'Paciente');
    m.puntosCalientes.slice(1).forEach((p, i) => marca(p.x, p.y, '#16a34a', `#${i + 2}`));
    if (m.gateway) marca(m.gateway.x, m.gateway.y, '#2563eb', 'Gateway');
    if (m.repetidorInterior) marca(m.repetidorInterior.x, m.repetidorInterior.y, '#9333ea', 'Repetidor');
  }, [lienzoMontado, resultado, paredes, transmisores]);

  const m = resultado.mapa;
  const fmt = (v: number) => v.toFixed(1);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl max-h-[92vh] overflow-y-auto" data-testid="mapa-rf-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Wifi className="w-5 h-5 text-blue-600" /> Mapa RF — Bluetooth LE 2.4 GHz (telemetría del paciente)
          </DialogTitle>
        </DialogHeader>
        <p className="text-[11px] text-slate-600">
          Estimación con el modelo multi-pared (COST 231 / ITU-R P.2040-3). La radiación gamma del paciente <b>no</b> altera
          la propagación de forma apreciable; lo que atenúa la señal son los blindajes, el cuerpo y el agua. Es una guía de
          ubicación: confirma con una medición de RSSI en sitio. No es un cálculo de blindaje.
        </p>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
          <Campo id="rf-ptx" etiqueta="Potencia Tx (dBm)" valor={ptx} onChange={setPtx} />
          <Campo id="rf-sens" etiqueta="Sensibilidad (dBm)" valor={sens} onChange={setSens} />
          <Campo id="rf-margen" etiqueta="Margen exigido (dB)" valor={margen} onChange={setMargen} />
          <Campo id="rf-cuerpo" etiqueta="Pérdida por cuerpo (dB)" valor={cuerpo} onChange={setCuerpo} />
          <Campo id="rf-tope" etiqueta="Fuga en muro plomado (dB)" valor={tope} onChange={setTope} />
          <Campo id="rf-n" etiqueta="Exponente n (2 = espacio libre)" valor={nExp} onChange={(v) => setNExp(Math.min(4, Math.max(1.5, v)))} paso={0.1} />
          <Campo id="rf-celda" etiqueta="Celda (m)" valor={celda} onChange={(v) => setCelda(Math.max(0.1, v))} paso={0.05} />
          <label className="flex items-center gap-1.5 text-[11px] text-slate-700 col-span-2">
            <input type="checkbox" checked={capaDosis} onChange={(e) => setCapaDosis(e.target.checked)} data-testid="rf-capa-dosis" />
            Capa de dosis en la electrónica (I-131, sin blindaje: conservador)
          </label>
          {capaDosis && <>
            <Campo id="rf-act" etiqueta="Actividad (MBq)" valor={actividad} onChange={setActividad} paso={100} />
            <Campo id="rf-est" etiqueta="Estancia (h)" valor={estancia} onChange={setEstancia} />
          </>}
        </div>
        {resultado.error && <p className="text-xs text-amber-700" role="alert">{resultado.error}</p>}
        {m && (
          <div className="grid md:grid-cols-[auto_1fr] gap-3">
            <canvas ref={refLienzo} className="border rounded" aria-label="Mapa de RSSI estimado" />
            <div className="text-[11px] space-y-1.5">
              <p><span className="inline-block w-3 h-3 align-middle bg-green-500/60 mr-1" />≥ sensibilidad + 30 dB · <span className="inline-block w-3 h-3 align-middle bg-red-500/60 mx-1" />en el umbral · <span className="inline-block w-3 h-3 align-middle bg-slate-500/60 mx-1" />zona muerta</p>
              <p className="text-slate-600"><span className="inline-block w-2.5 h-2.5 rounded-full align-middle bg-red-600 mr-1" />paciente · <span className="inline-block w-2.5 h-2.5 rounded-full align-middle bg-blue-600 mx-1" />gateway · <span className="inline-block w-2.5 h-2.5 rounded-full align-middle bg-green-600 mx-1" />puntos calientes #2… · <span className="inline-block w-2.5 h-2.5 rounded-full align-middle bg-violet-600 mx-1" />repetidor · línea gruesa: muro limitado por fuga</p>
              {m.gateway && <p data-testid="rf-gateway"><b>Gateway sugerido (fuera de la zona):</b> RSSI {fmt(m.gateway.rssi_dBm)} dBm, margen {fmt(m.gateway.margen_dB)} dB{m.gateway.margen_dB < m.enlace.margen_dB ? ' — no cumple el margen' : ''}.</p>}
              {m.repetidorInterior && <p data-testid="rf-repetidor"><b>Repetidor interior:</b> RSSI {fmt(m.repetidorInterior.rssi_dBm)} dBm{m.repetidorInterior.dosis_Gy != null ? `, dosis en su electrónica ${m.repetidorInterior.dosis_Gy.toFixed(3)} Gy en la estancia` : ''}. Sacar el dato por cable o fibra por una penetración con laberinto.</p>}
              {(!m.gateway || m.gateway.margen_dB < m.enlace.margen_dB) && !m.repetidorInterior && <p className="text-amber-700">Ninguna celda cumple el margen: revisa ventanas, puertas o baja el margen.</p>}
              <p><b>Zonas muertas:</b> {m.zonasMuertas.length} ({m.zonasMuertas.reduce((s, z) => s + z.area_m2, 0).toFixed(1)} m²).</p>
              <p><b>Puntos calientes de señal (exterior):</b> {m.puntosCalientes.map((p) => `${fmt(p.rssi_dBm)} dBm`).join(' · ')}</p>
              {m.dosis_Gy && <p className="text-violet-700" data-testid="rf-dosis-resumen">Dosis acumulada máxima en la malla: {dosisMax(m.dosis_Gy).toFixed(2)} Gy{m.gateway?.dosis_Gy != null ? ` · en el gateway: ${m.gateway.dosis_Gy.toFixed(4)} Gy` : ''}{dosisMax(m.dosis_Gy) < UMBRAL_TID.precaucion_Gy ? ' — ninguna celda llega al umbral de precaución.' : '.'}</p>}
              {m.dosis_Gy && <p className="text-violet-700">Recuadro morado: ≥ {UMBRAL_TID.precaucion_Gy} Gy acumulados (criterio de precaución; fallas COTS documentadas desde {UMBRAL_TID.fallaCOTS_Gy} Gy).</p>}
            </div>
          </div>
        )}
        {paredes.length > 0 && (
          <table className="w-full text-[10px] mt-2">
            <thead><tr className="text-left text-slate-500"><th>Muro</th><th>Material RF</th><th>Espesor (mm)</th><th>Origen</th><th>Pérdida (dB)</th></tr></thead>
            <tbody>
              {paredes.map((w) => {
                const capa = w.barrera.capas[0];
                const p = m?.perdidasPared[w.id];
                return (
                  <tr key={w.id} className="border-t">
                    <td className="pr-2">{w.nombre}</td>
                    <td>
                      <select aria-label={`Material RF de ${w.nombre}`} className="border rounded px-1" value={capa?.material}
                        onChange={(e) => setAjustes((a) => ({ ...a, [w.id]: { material: e.target.value, espesor_mm: capa?.espesor_mm ?? 150 } }))}>
                        {Object.values(MATERIALES_RF).map((mat) => <option key={mat.id} value={mat.id}>{mat.nombre}</option>)}
                      </select>
                    </td>
                    <td>
                      <input aria-label={`Espesor de ${w.nombre}`} type="number" className="border rounded px-1 w-20" value={Math.round((capa?.espesor_mm ?? 0) * 100) / 100}
                        onChange={(e) => setAjustes((a) => ({ ...a, [w.id]: { material: capa?.material ?? 'concreto', espesor_mm: Number(e.target.value) || 0 } }))} />
                    </td>
                    <td className={w.origenEspesor === 'supuesto' ? 'text-amber-700' : ''}>{w.origenEspesor}{w.barrera.capas.length > 1 ? ` (${w.barrera.capas.length} capas)` : ''}</td>
                    <td>{p ? `${fmt(p.total_dB)}${p.limitadaPorFuga ? ' (fuga)' : ''}` : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </DialogContent>
    </Dialog>
  );
}
