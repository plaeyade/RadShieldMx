/**
 * Tarea 125: animación de los 7 días posteriores al I-131 en el mapa de dosis del cuarto (ejemplo
 * SINTÉTICO: cuarto de 6 × 6 m con muros de concreto y puerta plomada, ablación de 3.7 GBq con constantes
 * ilustrativas; la malla sale 1.5 m del cuarto para ver pasillo y vecinos). Escala de color
 * logarítmica fija para todos los cuadros, así se ve cómo baja la tasa con los días.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Pause, Play } from 'lucide-react';
import { animarYodo, CUARTO_EJEMPLO, type AnimacionYodo } from '@/lib/animacionYodo';
import { BIOCINETICA_ABLACION } from '@/lib/biocineticaYodo';

const T_MIN = 0.1; // μSv/h: piso de la escala de color

function color(v: number, maxLog: number): string {
  const r = Math.min(Math.max((Math.log10(Math.max(v, T_MIN)) - Math.log10(T_MIN)) / (maxLog - Math.log10(T_MIN)), 0), 1);
  // azul → verde → amarillo → rojo
  const h = (1 - r) * 230;
  return `hsl(${h.toFixed(0)}, 85%, ${(45 + 10 * (1 - r)).toFixed(0)}%)`;
}

function CuadroCanvas({ a, i, maxLog }: { a: AnimacionYodo; i: number; maxLog: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx) return;
    const lado = 360;
    c.width = lado; c.height = lado;
    const { nx, ny, zona } = a;
    const cw = lado / nx, ch = lado / ny;
    const cuadro = a.cuadros[i];
    for (let iy = 0; iy < ny; iy++) for (let ix = 0; ix < nx; ix++) {
      ctx.fillStyle = color(cuadro.tasa[iy * nx + ix], maxLog);
      ctx.fillRect(ix * cw, (ny - 1 - iy) * ch, cw + 0.5, ch + 0.5);
    }
    const aX = (x: number) => ((x - zona.x0) / (zona.x1 - zona.x0)) * lado;
    const aY = (y: number) => lado - ((y - zona.y0) / (zona.y1 - zona.y0)) * lado;
    for (const m of a.muros) {
      const plomo = /plomo|lead|pb/i.test(m.material);
      ctx.strokeStyle = plomo ? '#6b21a8' : '#334155';
      ctx.lineWidth = plomo ? 3 : 5;
      ctx.beginPath(); ctx.moveTo(aX(m.x0), aY(m.y0)); ctx.lineTo(aX(m.x1), aY(m.y1)); ctx.stroke();
    }
    const p = CUARTO_EJEMPLO.posiciones;
    ctx.strokeStyle = '#111'; ctx.lineWidth = 1.5;
    ctx.strokeRect(aX(-2.1), aY(1.0), aX(-0.9) - aX(-2.1), aY(-1.0) - aY(1.0)); // cama
    ctx.fillStyle = '#111'; ctx.font = '11px sans-serif';
    ctx.fillText('cama', aX(-2.05), aY(-1.15));
    ctx.beginPath(); ctx.arc(aX(p.sanitario.x), aY(p.sanitario.y), 7, 0, 2 * Math.PI); ctx.stroke();
    ctx.fillText('sanitario', aX(p.sanitario.x) - 22, aY(p.sanitario.y) - 10);
    for (const q of CUARTO_EJEMPLO.puntos) {
      ctx.fillStyle = '#fff'; ctx.fillRect(aX(q.x) - 4, aY(q.y) - 4, 8, 8);
      ctx.strokeRect(aX(q.x) - 4, aY(q.y) - 4, 8, 8);
    }
  }, [a, i, maxLog]);
  return <canvas ref={ref} className="border rounded-lg" style={{ width: 360, height: 360 }} aria-label="Mapa de tasa de dosis del cuarto" />;
}

export default function AnimacionYodoPanel() {
  const a = useMemo(() => animarYodo(BIOCINETICA_ABLACION, { ...CUARTO_EJEMPLO, nx: 36, ny: 36, cadaH: 2 }), []);
  const maxLog = useMemo(() => {
    let m = T_MIN;
    for (const c of a.cuadros) for (const v of c.tasa) if (v > m) m = v;
    return Math.log10(m);
  }, [a]);
  const [i, setI] = useState(0);
  const [corriendo, setCorriendo] = useState(false);
  useEffect(() => {
    if (!corriendo) return;
    const id = setInterval(() => setI((k) => (k + 1 >= a.cuadros.length ? 0 : k + 1)), 120);
    return () => clearInterval(id);
  }, [corriendo, a.cuadros.length]);
  const c = a.cuadros[i];
  const dia = c.t_h / 24;
  return (
    <div className="flex flex-col items-center gap-3">
      <div className="flex items-center gap-2 text-xs">
        <Badge variant="outline">Ejemplo sintético</Badge>
        <span>
          I-131 3.7 GBq (ablación) · {a.dias} días · muros de concreto 150 mm y puerta con 3 mm de Pb
          {a.muroSinDatos ? ' · algún muro sin datos de banda ancha (tratado como transparente)' : ''}
        </span>
      </div>
      <CuadroCanvas a={a} i={i} maxLog={maxLog} />
      <div className="w-full flex items-center gap-2">
        <Button size="sm" variant="outline" onClick={() => setCorriendo((v) => !v)} aria-label={corriendo ? 'Pausar' : 'Reproducir'}>
          {corriendo ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
        </Button>
        <input type="range" min={0} max={a.cuadros.length - 1} value={i} className="flex-1"
          onChange={(e) => { setCorriendo(false); setI(Number(e.target.value)); }} aria-label="Hora tras la dosis" />
        <Label className="text-xs w-28 text-right">día {dia.toFixed(1)} ({c.t_h.toFixed(0)} h)</Label>
      </div>
      <div className="w-full grid grid-cols-2 gap-2 text-[11px]">
        <div className="bg-slate-50 rounded p-2 border">En el cuerpo: <b>{c.cuerpo_MBq.toFixed(0)} MBq</b></div>
        <div className="bg-slate-50 rounded p-2 border">Excretas (sanitario): <b>{c.excretas_MBq.toFixed(0)} MBq</b></div>
        {c.puntos.map((q) => (
          <div key={q.nombre} className="bg-slate-50 rounded p-2 border">
            {q.nombre}: <b>{q.tasa.toFixed(1)} μSv/h</b> · acumulada <b>{(q.acumulada / 1000).toFixed(2)} mSv</b>
          </div>
        ))}
      </div>
      <p className="text-[10px] text-slate-500">
        Escala logarítmica fija de {T_MIN} a {(10 ** maxLog).toFixed(0)} μSv/h. Muros con transmisión de banda ancha
        (Archer, JACMP 2025) y espesor normal, sin corrección por oblicuidad (conservador). Constantes biocinéticas ilustrativas
        [POR VERIFICAR, ICRP 128/137]; para un paciente real la captación y la vida media vienen del rastreo.
        Investigación; no sustituye la memoria analítica firmada.
      </p>
    </div>
  );
}
