// Todas las banderas del Mapa RF 3D encendidas a la vez (juntas FDTD, Sionna/mediciones, TID y salas): cambiar de sala
// no rompe el diálogo aunque las juntas de ejemplo sean del cuarto de I-131.
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useCanvasStore } from '@/stores/canvasStore';
import { planoEjemploCompleto } from '@/lib/ejemploGuiado';
import { ORDEN_SALAS } from '@/lib/rf/efectosSalas';

vi.mock('@/lib/featureFlags', async (orig) => ({
  ...(await orig<typeof import('@/lib/featureFlags')>()),
  ELECTRONICA_TID_3D: true, ELECTRONICA_SALAS: true, RF_JUNTAS_FDTD: true, RF_SIONNA_MEDICIONES: true,
}));

describe('MapaRF3DDialog con todas las banderas RF', () => {
  it('recorre las 13 salas', async () => {
    const { default: MapaRF3DDialog } = await import('@/sections/dialogs/MapaRF3DDialog');
    useCanvasStore.getState().reset(planoEjemploCompleto());
    render(<MapaRF3DDialog open onOpenChange={() => {}} />);
    for (const s of ORDEN_SALAS) {
      fireEvent.change(screen.getByTestId('efx-sala'), { target: { value: s } });
      if (s === 'i131') expect(screen.getByTestId('tid-tabla')).toBeTruthy();
      else expect(screen.getByTestId('efx-tabla').querySelectorAll('tbody tr').length).toBeGreaterThanOrEqual(4);
    }
    fireEvent.click(screen.getByTestId('tid-geom-plano'));
    fireEvent.change(screen.getByTestId('efx-sala'), { target: { value: 'linac' } });
    expect(screen.getByTestId('efx-panel')).toBeTruthy();
  }, 60000);
});
