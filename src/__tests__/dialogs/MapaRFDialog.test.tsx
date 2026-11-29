// Mapa RF (docs/MAPA-RF.md): el diálogo lee el plano del proyecto, no lo modifica y sugiere un gateway.
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import MapaRFDialog from '@/sections/dialogs/MapaRFDialog';
import { useCanvasStore } from '@/stores/canvasStore';
import { planoEjemploCompleto } from '@/lib/ejemploGuiado';

describe('MapaRFDialog', () => {
  it('con el plano de «Guíame» muestra gateway y la tabla de muros sin tocar el plano', () => {
    useCanvasStore.getState().reset(planoEjemploCompleto());
    const antes = JSON.stringify(useCanvasStore.getState().floorPlan);
    render(<MapaRFDialog open onOpenChange={() => {}} />);
    expect(screen.getByTestId('mapa-rf-dialog')).toBeTruthy();
    expect(screen.getByTestId('rf-gateway').textContent).toMatch(/dBm/);
    expect(screen.getByLabelText('Material RF de Captación — muro norte (oficinas)')).toBeTruthy();
    expect(JSON.stringify(useCanvasStore.getState().floorPlan)).toBe(antes);
  });

  it('sin muros avisa en vez de calcular', () => {
    useCanvasStore.getState().reset({ ...planoEjemploCompleto(), barriers: [], sources: [] });
    render(<MapaRFDialog open onOpenChange={() => {}} />);
    expect(screen.getByRole('alert').textContent).toMatch(/no tiene muros/);
  });
});
