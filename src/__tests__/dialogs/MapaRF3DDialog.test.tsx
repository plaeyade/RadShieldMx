// Mapa RF 3D multi-señal (docs/MAPA-RF-3D.md): el diálogo lee el plano, no lo modifica y calcula las capas.
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import MapaRF3DDialog from '@/sections/dialogs/MapaRF3DDialog';
import { useCanvasStore } from '@/stores/canvasStore';
import { planoEjemploCompleto } from '@/lib/ejemploGuiado';

describe('MapaRF3DDialog', () => {
  it('con el plano de «Guíame» muestra cobertura por capa, tabla por banda y no toca el plano', () => {
    useCanvasStore.getState().reset(planoEjemploCompleto());
    const antes = JSON.stringify(useCanvasStore.getState().floorPlan);
    render(<MapaRF3DDialog open onOpenChange={() => {}} />);
    expect(screen.getByTestId('mapa-rf3d-dialog')).toBeTruthy();
    const cob = screen.getByTestId('rf3d-cobertura');
    expect(cob.textContent).toMatch(/LTE 700/);
    expect(cob.textContent).toMatch(/TV abierta UHF/);
    expect(screen.getByTestId('rf3d-tabla-materiales').textContent).toMatch(/Plomo 2 mm/);
    expect(JSON.stringify(useCanvasStore.getState().floorPlan)).toBe(antes);
  });

  it('mediciones sintéticas activan la fusión y reportan el RMSE', () => {
    useCanvasStore.getState().reset(planoEjemploCompleto());
    render(<MapaRF3DDialog open onOpenChange={() => {}} />);
    fireEvent.click(screen.getByTestId('rf3d-sinteticas'));
    expect(screen.getByTestId('rf3d-fusion-resumen').textContent).toMatch(/RMSE del modelo/);
  });

  it('sin muros avisa en vez de calcular', () => {
    useCanvasStore.getState().reset({ ...planoEjemploCompleto(), barriers: [], sources: [] });
    render(<MapaRF3DDialog open onOpenChange={() => {}} />);
    expect(screen.getAllByRole('alert')[0].textContent).toMatch(/no tiene muros/);
  });
});
