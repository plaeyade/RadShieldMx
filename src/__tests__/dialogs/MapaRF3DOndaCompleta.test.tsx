// Mapa RF 3D con VITE_RF_JUNTAS_FDTD y VITE_RF_SIONNA_MEDICIONES encendidas (y ELECTRONICA_TID_3D para el cuarto de ejemplo).
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useCanvasStore } from '@/stores/canvasStore';
import { planoEjemploCompleto } from '@/lib/ejemploGuiado';

vi.mock('@/lib/featureFlags', async (orig) => ({
  ...(await orig<typeof import('@/lib/featureFlags')>()), ELECTRONICA_TID_3D: true, RF_JUNTAS_FDTD: true, RF_SIONNA_MEDICIONES: true,
}));

const coberturaWifi = () => screen.getByTestId('rf3d-cobertura').textContent!.match(/Wi-Fi 2\.4 GHz\d+interior([\d%/ ]+)/)?.[1] ?? '';

describe('MapaRF3DDialog con juntas FDTD y Sionna/protocolo', () => {
  it('muestra las juntas de la puerta del cuarto de ejemplo y su efecto en la cobertura; no toca el plano', async () => {
    const { default: MapaRF3DDialog } = await import('@/sections/dialogs/MapaRF3DDialog');
    useCanvasStore.getState().reset(planoEjemploCompleto());
    const antes = JSON.stringify(useCanvasStore.getState().floorPlan);
    render(<MapaRF3DDialog open onOpenChange={() => {}} />);
    expect(screen.getByTestId('rf3d-juntas')).toBeTruthy();
    expect(screen.getByDisplayValue('Puerta: jamba izquierda')).toBeTruthy();
    expect(screen.getByDisplayValue(/Pasacables/)).toBeTruthy();
    fireEvent.change(screen.getByTestId('rf3d-visible'), { target: { value: 'wifi24' } });
    expect(screen.getByTestId('rf3d-juntas-equivalente').textContent).toMatch(/Cuarto I-131 — muro sur/);
    const con = coberturaWifi();
    fireEvent.click(screen.getByTestId('rf3d-juntas-activas'));
    const sin = coberturaWifi();
    expect(con).not.toBe(sin);
    expect(JSON.stringify(useCanvasStore.getState().floorPlan)).toBe(antes);
  });

  it('el CSV del protocolo pasa a la fusión de mediciones', async () => {
    const { default: MapaRF3DDialog } = await import('@/sections/dialogs/MapaRF3DDialog');
    useCanvasStore.getState().reset(planoEjemploCompleto());
    render(<MapaRF3DDialog open onOpenChange={() => {}} />);
    expect(screen.getByTestId('rf3d-sionna')).toBeTruthy();
    fireEvent.change(screen.getByTestId('rf3d-visible'), { target: { value: 'ble' } });
    const filas = ['punto_id,x_m,y_m,z_m,tecnologia,metrica,valor_dBm,orientacion_deg,puerta'];
    [[3, 3], [4, 4], [5, 5], [3, 5], [5, 3]].forEach(([x, y], k) => [0, 90, 180, 270].forEach((o) => filas.push(`P${k},${x},${y},1,BLE,RSSI,${-95 - k},${o},cerrada`)));
    fireEvent.change(screen.getByTestId('rf3d-protocolo-csv'), { target: { value: filas.join('\n') } });
    fireEvent.click(screen.getByTestId('rf3d-protocolo-leer'));
    expect(screen.getByTestId('rf3d-protocolo-resumen').textContent).toMatch(/20 lecturas válidas → 5 puntos/);
    fireEvent.click(screen.getByTestId('rf3d-protocolo-usar'));
    expect(screen.getByTestId('rf3d-fusion-resumen').textContent).toMatch(/^5 mediciones en esta capa/);
  });
});
