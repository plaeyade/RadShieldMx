import { describe, expect, it } from 'vitest';
import {
  cajaEnvolvente, detectarFormato, esErrorCSP, importarMallas, mallasDesdeIFC, mallasDesdeSTEP, transformar, urlOcct, urlWebIfc,
  type IfcApiMinima, type OcctMinimo,
} from '@/lib/medical3D/importarBunkerReal';

describe('importarBunkerReal', () => {
  it('detecta el formato por extensión', () => {
    expect(detectarFormato('cuarto.GLB')).toBe('gltf');
    expect(detectarFormato('escaneo_polycam.gltf')).toBe('gltf');
    expect(detectarFormato('hospital.ifc')).toBe('ifc');
    expect(detectarFormato('blindaje.stp')).toBe('step');
    expect(detectarFormato('nube.e57')).toBeNull();
  });

  it('IFC: aplica la matriz de columnas de web-ifc y conserva color', () => {
    // Triángulo unitario, trasladado (2, 0, 3) por la matriz de la geometría colocada.
    const v = new Float32Array([0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]);
    const api: IfcApiMinima = {
      OpenModel: () => 7,
      StreamAllMeshes: (_id, cb) => cb({ expressID: 99, geometries: { size: () => 1, get: () => ({ color: { x: 0.5, y: 0.5, z: 0.5, w: 1 }, geometryExpressID: 5, flatTransformation: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 2, 0, 3, 1] }) } }),
      GetGeometry: () => ({ GetVertexData: () => 1, GetVertexDataSize: () => 18, GetIndexData: () => 2, GetIndexDataSize: () => 3 }),
      GetVertexArray: () => v,
      GetIndexArray: () => new Uint32Array([0, 1, 2]),
      CloseModel: () => {},
    };
    const [m] = mallasDesdeIFC(api, new Uint8Array());
    expect(Array.from(m.posiciones)).toEqual([2, 0, 3, 3, 0, 3, 2, 1, 3]);
    expect(Array.from(m.normales!.slice(0, 3))).toEqual([0, 1, 0]);
    expect(m.color).toEqual([0.5, 0.5, 0.5, 1]);
    expect(transformar([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 2, 3, 1], 0, 0, 0)).toEqual([1, 2, 3]);
  });

  it('STEP: pasa de +Z arriba (CAD) a +Y arriba y pide metros a OpenCascade', () => {
    let params: Record<string, unknown> | null = null;
    const occt: OcctMinimo = {
      ReadStepFile: (_b, p) => { params = p; return { success: true, meshes: [{ name: 'muro', attributes: { position: { array: [0, 0, 0, 1, 0, 0, 0, 0, 2.5] } }, index: { array: [0, 1, 2] }, color: [0.6, 0.6, 0.6] }] }; },
    };
    const [m] = mallasDesdeSTEP(occt, new Uint8Array());
    expect(params!.linearUnit).toBe('meter');
    expect(Array.from(m.posiciones).map((v) => v + 0)).toEqual([0, 0, 0, 1, 0, 0, 0, 2.5, 0]);
    expect(cajaEnvolvente([m])!.max[1]).toBe(2.5);
    expect(() => mallasDesdeSTEP({ ReadStepFile: () => ({ success: false, meshes: [] }) }, new Uint8Array())).toThrow(/STEP/);
  });

  it('sin la URL de la biblioteca WASM, IFC y STEP se rechazan con un mensaje que dice qué configurar', async () => {
    expect(urlWebIfc('')).toBeNull();
    expect(urlOcct('  ')).toBeNull();
    expect(urlWebIfc('/wasm/web-ifc-api.js')).toBe('/wasm/web-ifc-api.js');
    await expect(importarMallas('ifc', new Uint8Array())).rejects.toThrow(/VITE_WEB_IFC_URL/);
    await expect(importarMallas('step', new Uint8Array())).rejects.toThrow(/VITE_OCCT_IMPORT_URL/);
  });

  it('reconoce el bloqueo de la CSP (embind necesita unsafe-eval)', () => {
    expect(esErrorCSP(new EvalError('x'))).toBe(true);
    expect(esErrorCSP(new Error("Evaluating a string as JavaScript violates the following Content Security Policy directive because 'unsafe-eval'"))).toBe(true);
    expect(esErrorCSP(new Error('404'))).toBe(false);
  });
});
