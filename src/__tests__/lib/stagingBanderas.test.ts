// Staging, etapa 2 (15-12-2026, docs/STAGING.md): `.env.staging` enciende la vista 3D Babylon (etapa 1) y los
// visores Curvas Isodosis y Heat Map Avanzado (etapa 2).
// Si alguien enciende otra bandera en staging sin su PR de etapa, esta prueba falla.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { visor3DBabylonActivo } from '@/lib/featureFlags';

function leerEnv(ruta: string): Record<string, string> {
  const valores: Record<string, string> = {};
  for (const linea of readFileSync(ruta, 'utf8').split(/\r?\n/)) {
    const t = linea.trim();
    if (!t || t.startsWith('#')) continue;
    const i = t.indexOf('=');
    if (i <= 0) continue;
    const clave = t.slice(0, i).trim();
    expect(valores, `clave repetida en .env.staging: ${clave}`).not.toHaveProperty(clave);
    valores[clave] = t.slice(i + 1).trim();
  }
  return valores;
}

const env = leerEnv(resolve(__dirname, '../../../.env.staging'));

/** Banderas booleanas de compilación que gobiernan visores, motor y menús (docs/BANDERAS.md §1–3). */
const BANDERAS_APAGADAS_ETAPA_1 = [
  'VITE_VISORES_EN_REVISION',
  'VITE_HEATMAP_GPU',
  'VITE_DEPURACION_RENDER',
  'VITE_MEDICAL_3D_BABYLON_ADAPTER',
  'VITE_MEDICAL_3D_BABYLON_RUNTIME',
  'VITE_MEDICAL_3D_UNITY_EXTERNAL_VIEWER',
  'VITE_MEDICAL_3D_UNITY_LOCAL_BUILD',
  'VITE_CANVAS_HIGH_RISK_CAD',
  'VITE_CANVAS_EVENT_CONTROLLER_V2',
  'VITE_ENABLE_BACKEND',
  'VITE_ENABLE_SERVICE_WORKER',
  'VITE_ENABLE_PACS_REAL',
  'VITE_ENABLE_PYODIDE_CDN',
  'VITE_ENABLE_OPENCV_CDN',
  'VITE_ENABLE_WEB_SCRAPER',
] as const;

describe('staging etapa 4: visores (etapas 1 a 3) + menú Avanzado, Mapa RF, electrónica, juntas FDTD y Sionna en beta', () => {
  it('enciende la vista 3D Babylon de forma explícita', () => {
    expect(env.VITE_VISOR_3D_BABYLON).toBe('true');
    expect(visor3DBabylonActivo(env.VITE_VISOR_3D_BABYLON)).toBe(true);
  });

  it('etapa 2: enciende Curvas Isodosis y Heat Map Avanzado, y no el interruptor común', () => {
    expect(env.VITE_VISOR_ISODOSIS).toBe('true');
    expect(env.VITE_VISOR_HEATMAP_AVANZADO).toBe('true');
    expect(env.VITE_VISORES_EN_REVISION).toBe('false');
  });

  it('etapa 3: enciende Isosuperficie 3D y 3D Dose Mapping (beta, no validado)', () => {
    expect(env.VITE_VISOR_ISOSUPERFICIE_3D).toBe('true');
    expect(env.VITE_VISOR_DOSE_MAPPING_3D).toBe('true');
  });

  it('etapa 4 (27-12-2026): menú Avanzado, Mapa RF/RF 3D, electrónica, juntas FDTD y Sionna en beta; GPU apagada', () => {
    for (const clave of [
      'VITE_MENU_AVANZADO',
      'VITE_MAPA_RF',
      'VITE_MAPA_RF_3D',
      'VITE_ELECTRONICA_TID_3D',
      'VITE_ELECTRONICA_SALAS',
      'VITE_RF_JUNTAS_FDTD',
      'VITE_RF_SIONNA_MEDICIONES',
    ]) {
      expect(env[clave], clave).toBe('true');
    }
    // Dependencias declaradas en docs/BANDERAS.md: los paneles de electrónica, juntas y Sionna viven dentro del Mapa RF 3D.
    expect(env.VITE_MAPA_RF_3D).toBe('true');
    expect(env.VITE_HEATMAP_GPU).toBe('false');
  });

  it.each(BANDERAS_APAGADAS_ETAPA_1)('%s queda apagada de forma explícita', (clave) => {
    expect(env[clave]).toBe('false');
  });

  it('ninguna otra bandera booleana se enciende', () => {
    const encendidas = Object.entries(env)
      .filter(([, v]) => v === 'true' || v === '1')
      .map(([k]) => k);
    expect(encendidas).toEqual([
      'VITE_VISOR_3D_BABYLON',
      'VITE_VISOR_ISODOSIS',
      'VITE_VISOR_HEATMAP_AVANZADO',
      'VITE_VISOR_ISOSUPERFICIE_3D',
      'VITE_VISOR_DOSE_MAPPING_3D',
      'VITE_MENU_AVANZADO',
      'VITE_MAPA_RF',
      'VITE_MAPA_RF_3D',
      'VITE_ELECTRONICA_TID_3D',
      'VITE_ELECTRONICA_SALAS',
      'VITE_RF_JUNTAS_FDTD',
      'VITE_RF_SIONNA_MEDICIONES',
    ]);
  });

  it('no lleva secretos ni URLs de servicios (todo VITE_* es público)', () => {
    for (const clave of ['VITE_OPENAI_API_KEY', 'VITE_SENTRY_DSN', 'VITE_GAMMA_URL', 'VITE_BACKEND_URL', 'VITE_ORTHANC_URL']) {
      expect(env[clave] ?? '').toBe('');
    }
    expect(env.VITE_EQUIPO_GLB_BASE ?? '').toBe('');
    for (const valor of Object.values(env)) expect(valor).not.toMatch(/^(sk-|ghp_|https?:\/\/)/);
  });
});
