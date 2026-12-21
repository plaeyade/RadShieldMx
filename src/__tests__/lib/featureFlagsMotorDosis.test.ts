import { describe, expect, it } from 'vitest';
import {
  DEPURACION_RENDER,
  HEATMAP_GPU,
  NOTA_VISOR_EN_REVISION,
  VISOR_3D_BABYLON,
  visor3DBabylonActivo,
  VISORES_EN_REVISION,
  esVisorEnRevision,
  filtrarVisoresEnRevision,
  visorDisponible,
} from '@/lib/featureFlags';
import { DEFAULT_COMMANDS } from '@/sections/dialogs/CommandPalette';

describe('banderas de la Fase 1 del motor de dosis', () => {
  it('están apagadas por omisión', () => {
    expect(VISORES_EN_REVISION).toBe(false);
    expect(HEATMAP_GPU).toBe(false);
    expect(DEPURACION_RENDER).toBe(false);
    expect(NOTA_VISOR_EN_REVISION).toMatch(/En revisión/);
  });

  it('la vista 3D Babylon está activa por omisión (autorización del propietario, 23-11-2026) y se puede apagar', () => {
    // HEATMAP_GPU y VISORES_EN_REVISION siguen en false; los cuatro visores en producción (etapa 2 el 08-12-2026; etapa 3 propuesta).
    expect(VISOR_3D_BABYLON).toBe(true);
    expect(visor3DBabylonActivo(undefined)).toBe(true);
    expect(visor3DBabylonActivo('')).toBe(true);
    expect(visor3DBabylonActivo('true')).toBe(true);
    expect(visor3DBabylonActivo('false')).toBe(false);
    expect(visor3DBabylonActivo('0')).toBe(false);
  });

  it('identifica los visores en revisión sin distinguir mayúsculas', () => {
    for (const id of ['isodosis', 'dose3D', 'heatMap', 'isosurface3d', 'heatmap', 'dose3d']) {
      expect(esVisorEnRevision(id)).toBe(true);
      expect(visorDisponible(id, true)).toBe(true);
    }
    // Etapa 3 en producción (propuesta): los cuatro visores activos.
    for (const id of ['isodosis', 'heatMap', 'heatmap', 'dose3D', 'isosurface3d', 'dose3d']) expect(visorDisponible(id)).toBe(true);
    expect(esVisorEnRevision('spatialDoseMap')).toBe(false);
    expect(visorDisponible('spatialDoseMap')).toBe(true);
  });

  it('filtra entradas de menú sólo mientras la bandera esté apagada', () => {
    const items = [{ id: 'isodosis' }, { id: 'calc' }, { id: 'isosurface3d' }];
    expect(filtrarVisoresEnRevision(items, (i) => i.id).map((i) => i.id)).toEqual(['isodosis', 'calc', 'isosurface3d']);
    expect(filtrarVisoresEnRevision(items, (i) => i.id, true)).toHaveLength(3);
  });

  it('la paleta de comandos ofrece los cuatro visores de las etapas 2 y 3', () => {
    const ids = DEFAULT_COMMANDS({}).map((c) => c.id);
    expect(ids).toContain('isodosis');
    expect(ids).toContain('dose3d');
    expect(ids).toContain('calc');
  });
});
