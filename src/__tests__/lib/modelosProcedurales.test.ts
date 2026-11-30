// Modelos 3D genéricos procedurales (src/lib/modelos3d) y su manifiesto de licencias (docs/MODELOS-3D-LIBRES.md).
import { describe, expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import {
  CATALOGO_PROCEDURAL, MODELO_POR_FORMA, PATRON_GAMMACAMARA, TIPOS_PROCEDURALES, cajaEnvolvente, mobiliarioCuarto, modeloProcedural, rotYHacia,
} from '@/lib/modelos3d/procedurales';
import { construirProcedural } from '@/lib/modelos3d/construirProcedural';
import { modeloGlbParaEquipo } from '@/lib/medical3D/modelosEquipoGlb';
import { EQUIPOS_CUARTO_I131 } from '@/lib/rf/electronicaTID';
import manifiesto from '@/data/modelos3d/manifiesto.json';

describe('modelos procedurales', () => {
  it.each(TIPOS_PROCEDURALES)('%s: la caja envolvente coincide con las dimensiones declaradas (±2 cm) y apoya en el piso', (tipo) => {
    const m = modeloProcedural(tipo);
    const c = cajaEnvolvente(m.piezas);
    m.dimensiones_m.forEach((d, k) => expect(Math.abs(c.tam[k] - d)).toBeLessThan(0.02));
    if (m.anclaje === 'piso') expect(Math.abs(c.min[1])).toBeLessThan(0.002);
    else expect(Math.abs((c.min[1] + c.max[1]) / 2)).toBeLessThan(0.05); // centrado en su altura
  });

  it('el monitor y la bomba llevan su soporte hasta el piso cuando se da la altura', () => {
    for (const [tipo, h] of [['monitor_signos', 1.5], ['bomba_infusion', 1.1]] as const) {
      const c = cajaEnvolvente(modeloProcedural(tipo, { alturaCentro_m: h }).piezas);
      expect(c.min[1]).toBeCloseTo(-h, 2);
    }
  });

  it('cada forma de equipo del cuarto de I-131 tiene modelo', () => {
    for (const e of EQUIPOS_CUARTO_I131) expect(MODELO_POR_FORMA[e.forma]).toBeDefined();
  });

  it('la gammacámara no se confunde con el Gamma Knife (la escena la clasifica como «gamma»)', () => {
    expect(PATRON_GAMMACAMARA.test('Gammacámara SPECT/CT')).toBe(true);
    expect(modeloGlbParaEquipo({ name: 'Gammacámara SPECT', kind: 'gammaKnife' })).toBeNull();
    expect(modeloGlbParaEquipo({ name: 'Leksell Gamma Knife Icon', kind: 'gammaKnife' })?.clave).toBe('elekta_leksell_gamma_knife');
    expect(modeloGlbParaEquipo({ name: 'Fuente gamma', kind: 'gammaKnife' })?.clave).toBe('elekta_leksell_gamma_knife');
  });

  it('mobiliario del cuarto de ejemplo: sin choques entre huellas y cada mueble en su recinto', () => {
    const m = mobiliarioCuarto({ x_m: 3.1, y_m: 4.24 }, true);
    const huella = (id: string) => {
      const x = m.find((q) => q.id === id)!;
      const c = cajaEnvolvente(modeloProcedural(x.tipo).piezas);
      const cs = Math.abs(Math.cos(x.rotY)), sn = Math.abs(Math.sin(x.rotY));
      const ax = (c.tam[0] * cs + c.tam[2] * sn) / 2, ay = (c.tam[0] * sn + c.tam[2] * cs) / 2;
      return { x0: x.x_m - ax, x1: x.x_m + ax, y0: x.y_m - ay, y1: x.y_m + ay, z0: x.z_m, z1: x.z_m + c.tam[1] };
    };
    const piso = m.filter((q) => CATALOGO_PROCEDURAL[q.tipo].anclaje === 'piso' && q.z_m === 0 && q.id !== 'mesa-puente');
    for (let a = 0; a < piso.length; a++) for (let b = a + 1; b < piso.length; b++) {
      const A = huella(piso[a].id), B = huella(piso[b].id);
      const choca = A.x0 < B.x1 && B.x0 < A.x1 && A.y0 < B.y1 && B.y0 < A.y1;
      expect(choca, `${piso[a].id} × ${piso[b].id}`).toBe(false);
    }
    const dentro = (id: string, r: [number, number, number, number]) => { const h = huella(id); expect(h.x0 >= r[0] && h.x1 <= r[2] && h.y0 >= r[1] && h.y1 <= r[3], id).toBe(true); };
    const cuarto: [number, number, number, number] = [2.08, 2.08, 5.92, 6.42], bano: [number, number, number, number] = [6.08, 2.08, 7.92, 3.92];
    ['cama', 'buro', 'silla', 'mampara'].forEach((id) => dentro(id, cuarto));
    ['sanitario', 'lavabo'].forEach((id) => dentro(id, bano));
    // La mesa puente pasa sobre la cama: su cubierta (0.93 m) queda por encima del colchón (0.70 m).
    expect(cajaEnvolvente(modeloProcedural('mesa_puente').piezas).max[1]).toBeGreaterThan(cajaEnvolvente(modeloProcedural('cama_hospital').piezas).max[1] - 0.1);
  });

  it('rotYHacia: el frente (+Z local) mira al punto pedido (norte del plano = −y)', () => {
    expect(rotYHacia({ x_m: 0, y_m: 0 }, { x_m: 0, y_m: -1 })).toBeCloseTo(0);
    expect(rotYHacia({ x_m: 0, y_m: 0 }, { x_m: 1, y_m: 0 })).toBeCloseTo(Math.PI / 2);
    expect(Math.abs(rotYHacia({ x_m: 0, y_m: 0 }, { x_m: 0, y_m: 1 }))).toBeCloseTo(Math.PI);
  });

  it('construirProcedural crea una malla por pieza y pinta el acento con el color del semáforo', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    for (const tipo of TIPOS_PROCEDURALES) {
      const { nodo, mallas } = construirProcedural(scene, tipo, null, { nombre: `t-${tipo}`, acento: '#dc2626' });
      expect(mallas.length).toBe(modeloProcedural(tipo).piezas.length);
      expect(mallas.every((m) => m.parent === nodo)).toBe(true);
    }
    const { mallas } = construirProcedural(scene, 'monitor_signos', null, { nombre: 'mon', acento: '#dc2626' });
    const carcasa = mallas.find((m) => m.name === 'mon-carcasa')!;
    expect((carcasa.material as unknown as { diffuseColor: { toHexString(): string } }).diffuseColor.toHexString()).toBe('#DC2626');
    scene.dispose(); engine.dispose();
  });
});

describe('manifiesto de modelos 3D', () => {
  it('cada modelo procedural está registrado con fuente, autor, licencia, fecha y atribución', () => {
    const ids = manifiesto.modelos.map((m) => m.id).sort();
    expect(ids).toEqual([...TIPOS_PROCEDURALES].sort());
    for (const m of manifiesto.modelos) {
      expect(m.fuente && m.url && m.autor && m.licencia && m.fechaVerificacion).toBeTruthy();
      expect(typeof m.atribucionRequerida).toBe('boolean');
      expect(m.redistribuible).toBe(true);
      expect(m.marcaOLogotipo).toBe(false);
      expect(m.dimensiones_m).toEqual(CATALOGO_PROCEDURAL[m.id as keyof typeof CATALOGO_PROCEDURAL].dimensiones_m);
    }
  });

  it('ninguna fuente externa se marca como integrada sin verificación modelo por modelo', () => {
    for (const f of manifiesto.fuentesExternasEvaluadas) expect(f.estado).toBe('no integrado');
  });
});
