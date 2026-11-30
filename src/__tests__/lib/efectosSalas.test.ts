// Efectos de la radiación en la electrónica por tipo de sala (VITE_ELECTRONICA_SALAS): motor src/lib/rf/efectosSalas.ts.
import { describe, expect, it } from 'vitest';
import {
  ESCALA_EJEMPLO_SALA_M_PX, ORDEN_SALAS, SALAS, UMBRALES_SALAS, cargaPorOmision, categoriaTG203, ejemploSala, evaluarEquipoSala,
  factorCalibracion, horasEquivalentes, importarCarga, recomendaciones, semaforoCombinado, siSobreAire, superficieInterior_m2,
  transmisionNeutrones, type ContextoSala, type TipoSala,
} from '@/lib/rf/efectosSalas';
import { paredesRFDesdePlano } from '@/lib/rf/mapaRF';

const ctxDe = (tipo: Exclude<TipoSala, 'i131'>, sinMuros = false): ContextoSala => {
  const s = SALAS[tipo];
  const ej = ejemploSala(tipo);
  const barreras = sinMuros ? [] : ej.barreras;
  const paredes = paredesRFDesdePlano({ name: 'x', scale_m_per_pixel: ESCALA_EJEMPLO_SALA_M_PX, barriers: barreras, sources: [] } as never);
  return { barreras, paredes, referencia: ej.referencia, esc: ESCALA_EJEMPLO_SALA_M_PX, modalidad: s.modalidad, superficie_m2: superficieInterior_m2(s.ejemplo.ancho_m, s.ejemplo.largo_m, 3), vida_anios: 10 };
};
const colocar = (tipo: Exclude<TipoSala, 'i131'>, id: string, ctx: ContextoSala) => {
  const q = SALAS[tipo].equipos.find((e) => e.id === id)!;
  return { ...q, x: ctx.referencia.x + q.dx_m / ctx.esc, y: ctx.referencia.y + q.dy_m / ctx.esc, z: q.z_m };
};

describe('catálogo de salas', () => {
  it('cubre las 13 salas pedidas (12 aquí + I-131 en su motor) con fuentes, equipos y evidencia', () => {
    expect(ORDEN_SALAS).toHaveLength(13);
    for (const s of Object.values(SALAS)) {
      const f = s.fuentes(cargaPorOmision(s));
      expect(f.length, s.id).toBeGreaterThan(0);
      expect(s.equipos.length, s.id).toBeGreaterThanOrEqual(5);
      for (const c of s.carga) expect(c.evidencia, `${s.id}.${c.clave}`).toBeTruthy();
      for (const x of f) { expect(x.ref.length).toBeGreaterThan(3); expect(x.K1m_Gy_anio).toBeGreaterThanOrEqual(0); }
    }
  });
  it('cada familia de componentes tiene fuente citada y DOI donde es publicación', () => {
    for (const u of Object.values(UMBRALES_SALAS)) {
      expect(u.fuente.length).toBeGreaterThan(5);
      if (u.evidencia === 'publicado') expect(u.fuente).toMatch(/doi:10\.|IEEE/);
    }
    expect(UMBRALES_SALAS.cied.fuente).toMatch(/10\.1002\/mp\.13838/);
  });
});

describe('física', () => {
  it('Si/aire de NIST: ≈ 1 a 511 keV y ≈ 7.6 a 30 keV', () => {
    expect(siSobreAire(511)).toBeCloseTo(1.0, 1);
    expect(siSobreAire(30)).toBeCloseTo(7.57, 1);
    expect(siSobreAire(55)).toBeGreaterThan(4.5);
  });
  it('decaimiento integrado: F-18 1 h ≈ 0.83 h', () => {
    expect(horasEquivalentes(109.77 / 60, 0, 1)).toBeCloseTo(0.832, 3);
  });
  it('ley del inverso del cuadrado sin muros y dosis proporcional a la carga', () => {
    const ctx = ctxDe('ct', true);
    const s = SALAS.ct;
    const f = s.fuentes(cargaPorOmision(s));
    const a = evaluarEquipoSala({ ...colocar('ct', 'camara', ctx), x: ctx.referencia.x + 1 / ctx.esc, y: ctx.referencia.y, z: 1.0 }, f, ctx);
    const b = evaluarEquipoSala({ ...colocar('ct', 'camara', ctx), x: ctx.referencia.x + 2 / ctx.esc, y: ctx.referencia.y, z: 1.0 }, f, ctx);
    expect(a.dosisAnual_Gy / b.dosisAnual_Gy).toBeCloseTo(4, 3);
    const f2 = s.fuentes({ ...cargaPorOmision(s), pacientes: 18000 });
    const c = evaluarEquipoSala({ ...colocar('ct', 'camara', ctx), x: ctx.referencia.x + 1 / ctx.esc, y: ctx.referencia.y, z: 1.0 }, f2, ctx);
    expect(c.dosisAnual_Gy / a.dosisAnual_Gy).toBeCloseTo(2, 6);
  });
  it('LINAC: neutrones sólo con energía alta > 10 MV; dentro del búnker la cámara queda en rojo por NIEL y SEU', () => {
    const s = SALAS.linac;
    expect(s.fuentes({ ...cargaPorOmision(s), energiaAlta_MV: 6 }).some((f) => (f.neutrones_anio ?? 0) > 0)).toBe(false);
    const f = s.fuentes(cargaPorOmision(s));
    expect(f.some((x) => (x.neutrones_anio ?? 0) > 0)).toBe(true);
    const ctx = ctxDe('linac');
    const r = evaluarEquipoSala(colocar('linac', 'camara', ctx), f, ctx);
    expect(r.fluenciaAnual_n).toBeGreaterThan(1e9);
    expect(r.evaluacion.semNIEL).toBe('rojo');
    expect(r.evaluacion.semSEU).toBe('rojo');
    expect(recomendaciones(r, 'buena').join(' ')).toMatch(/plomo no sirve/);
  });
  it('los muros de concreto atenúan neutrones (10^(−t/TVL)) y quitan el término de sala', () => {
    const ctx = ctxDe('linac');
    const fuera = { x: ctx.referencia.x, y: ctx.referencia.y + 5 / ctx.esc };
    const t = transmisionNeutrones(ctx.paredes, ctx.referencia, fuera);
    expect(t.muros).toBe(1);
    expect(t.T).toBeCloseTo(10 ** (-1500 / 250), 8);
    const f = SALAS.linac.fuentes(cargaPorOmision(SALAS.linac));
    const pc = evaluarEquipoSala({ ...colocar('linac', 'pc', ctx), ...fuera, z: 1 }, f, ctx);
    expect(pc.fluenciaAnual_n).toBeLessThan(1e5);
  });
  it('radiofarmacia: dentro de la celda rojo; fuera, la celda de 75 mm Pb protege', () => {
    const ctx = ctxDe('radiofarmacia');
    const f = SALAS.radiofarmacia.fuentes(cargaPorOmision(SALAS.radiofarmacia));
    expect(evaluarEquipoSala(colocar('radiofarmacia', 'modulo', ctx), f, ctx).evaluacion.semTID).toBe('rojo');
    expect(evaluarEquipoSala(colocar('radiofarmacia', 'pc', ctx), f, ctx).evaluacion.semTID).toBe('verde');
  });
});

describe('semáforo, TG-203 y calibración', () => {
  it('combinado: sin señal en un equipo que la necesita sube un nivel', () => {
    expect(semaforoCombinado('verde', 'sin-servicio', true)).toBe('ambar');
    expect(semaforoCombinado('ambar', 'sin-servicio', true)).toBe('rojo');
    expect(semaforoCombinado('verde', 'sin-servicio', false)).toBe('verde');
    expect(semaforoCombinado('ambar', 'buena', true)).toBe('ambar');
  });
  it('TG-203 Tabla VI: < 2 Gy bajo; 2–5 medio; > 5 alto; neutrones alto; dependiente al menos medio', () => {
    expect(categoriaTG203(1, false, false)).toBe('bajo');
    expect(categoriaTG203(3, false, false)).toBe('medio');
    expect(categoriaTG203(1, true, false)).toBe('medio');
    expect(categoriaTG203(6, false, false)).toBe('alto');
    expect(categoriaTG203(0.5, false, true)).toBe('alto');
  });
  it('cámara de ionización: el factor k reproduce la medición', () => {
    const f = SALAS.gammaKnife.fuentes(cargaPorOmision(SALAS.gammaKnife))[0];
    const k = factorCalibracion(f, { fuenteId: f.id, modo: 'tasa', valor_uGy: 25, d_m: 1 });
    expect(k).toBeCloseTo(0.5, 6);
    const ct = SALAS.ct.fuentes(cargaPorOmision(SALAS.ct))[0];
    expect(factorCalibracion(ct, { fuenteId: 'ct', modo: 'evento', valor_uGy: ct.porEvento1m_uGy! / 4, d_m: 2 })).toBeCloseTo(1, 6);
    expect(factorCalibracion(ct, { fuenteId: 'ct', modo: 'tasa', valor_uGy: 10, d_m: 1 })).toBeNull();
  });
});

describe('CURIE / inventario (agregados k ≥ 5)', () => {
  const base = { esquema: 'gamma.carga-sala.v1', origen: 'CURIE', sitio: 'Toluca', sala: 'petct', n: 2800, carga: { pacientes: 2800, A_MBq: 330, inventado: 1 } };
  it('aplica las claves de la sala e ignora las desconocidas', () => {
    const r = importarCarga(JSON.stringify(base), 'petct');
    expect(r.errores).toEqual([]);
    expect(r.carga).toEqual({ pacientes: 2800, A_MBq: 330 });
    expect(r.avisos.join(' ')).toMatch(/inventado/);
  });
  it('rechaza datos por paciente y agregados con n < 5', () => {
    expect(importarCarga(JSON.stringify({ ...base, registros: [{ curp: 'X' }] }), 'petct').errores.join(' ')).toMatch(/identifican/);
    expect(importarCarga(JSON.stringify({ ...base, n: 3 }), 'petct').errores.join(' ')).toMatch(/k ≥ 5/);
    expect(importarCarga('no', 'petct').errores).toHaveLength(1);
  });
  it('inventario: Ir-192 decae a la fecha de hoy', () => {
    const inv = { esquema: 'gamma.carga-sala.v1', origen: 'inventario', sala: 'hdr', fuentesSelladas: [{ nuclido: 'Ir-192', actividad_GBq: 370, fecha_ref: '2026-09-15' }] };
    const r = importarCarga(JSON.stringify(inv), 'hdr', new Date('2026-11-28'));
    expect(r.carga.A_GBq).toBeCloseTo(370 * Math.exp(-Math.LN2 * 74 / 73.83), 0);
  });
});
