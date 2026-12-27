// Efectos de la radiación en la electrónica por tipo de sala dentro del Mapa RF 3D (VITE_ELECTRONICA_SALAS + TID_3D).
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useCanvasStore } from '@/stores/canvasStore';
import { planoEjemploCompleto } from '@/lib/ejemploGuiado';

vi.mock('@/lib/featureFlags', async (orig) => ({ ...(await orig<typeof import('@/lib/featureFlags')>()), ELECTRONICA_TID_3D: true, ELECTRONICA_SALAS: true }));

describe('MapaRF3DDialog con ELECTRONICA_SALAS', () => {
  it('I-131 por omisión con su panel de siempre; al elegir LINAC aparece el panel de la sala con neutrones', async () => {
    const { default: MapaRF3DDialog } = await import('@/sections/dialogs/MapaRF3DDialog');
    useCanvasStore.getState().reset(planoEjemploCompleto());
    const antes = JSON.stringify(useCanvasStore.getState().floorPlan);
    render(<MapaRF3DDialog open onOpenChange={() => {}} />);
    expect(screen.getByTestId('tid-tabla')).toBeTruthy();
    expect(screen.queryByTestId('efx-panel')).toBeNull();
    fireEvent.change(screen.getByTestId('efx-sala'), { target: { value: 'linac' } });
    expect(screen.queryByTestId('tid-tabla')).toBeNull();
    const tabla = screen.getByTestId('efx-tabla');
    expect(tabla.textContent).toMatch(/Cámara de vigilancia/);
    expect(screen.getByTestId('efx-fuente-neutrones').textContent).toMatch(/Fotoneutrones/);
    expect(screen.getByTestId('efx-comb-camara').textContent).toMatch(/rojo/);
    expect(screen.getByTestId('tid-geometria').textContent).toMatch(/búnker de 7 × 7 m/);
    expect(screen.getByTestId('efx-tg203-cat').textContent).toMatch(/alto/);
    fireEvent.change(screen.getByTestId('efx-c-energiaAlta_MV'), { target: { value: '6' } });
    expect(screen.queryByTestId('efx-fuente-neutrones')).toBeNull();
    expect(JSON.stringify(useCanvasStore.getState().floorPlan)).toBe(antes);
  });

  it('calibración con la cámara de ionización y carga desde CURIE', async () => {
    const { default: MapaRF3DDialog } = await import('@/sections/dialogs/MapaRF3DDialog');
    useCanvasStore.getState().reset(planoEjemploCompleto());
    render(<MapaRF3DDialog open onOpenChange={() => {}} />);
    fireEvent.change(screen.getByTestId('efx-sala'), { target: { value: 'gammaKnife' } });
    expect(screen.getByTestId('efx-beta').textContent).toMatch(/Beta · no validado/);
    const gy = () => {
      const t = screen.getByTestId('efx-fila-monitor').querySelector('td.font-semibold')!.textContent!;
      return parseFloat(t) * (/µGy/.test(t) ? 1e-6 : /mGy/.test(t) ? 1e-3 : 1);
    };
    const a = gy();
    fireEvent.change(screen.getByTestId('efx-cal-valor'), { target: { value: '100' } });
    expect(screen.getByTestId('efx-cal-k').textContent).toMatch(/k = 2\.00/);
    expect(gy() / a).toBeCloseTo(2, 1);

    fireEvent.change(screen.getByTestId('efx-sala'), { target: { value: 'petct' } });
    const json = JSON.stringify({ esquema: 'gamma.carga-sala.v1', origen: 'CURIE', sala: 'petct', n: 1200, carga: { pacientes: 6000 } });
    const archivo = new File([json], 'carga-petct.json', { type: 'application/json' });
    fireEvent.change(screen.getByTestId('efx-curie-archivo'), { target: { files: [archivo] } });
    await waitFor(() => expect(screen.getAllByTestId('efx-curie-msg')[0].textContent).toMatch(/1 campos de carga aplicados/));
    expect((screen.getByTestId('efx-c-pacientes') as HTMLInputElement).value).toBe('6000');
  });
});
