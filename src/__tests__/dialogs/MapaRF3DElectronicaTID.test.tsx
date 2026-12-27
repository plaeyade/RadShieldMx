// Electrónica en el cuarto de I-131 dentro del Mapa RF 3D (VITE_ELECTRONICA_TID_3D): con la bandera encendida.
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useCanvasStore } from '@/stores/canvasStore';
import { planoEjemploCompleto } from '@/lib/ejemploGuiado';

vi.mock('@/lib/featureFlags', async (orig) => ({ ...(await orig<typeof import('@/lib/featureFlags')>()), ELECTRONICA_TID_3D: true }));

describe('MapaRF3DDialog con ELECTRONICA_TID_3D', () => {
  it('cuarto plomado de ejemplo: tabla por equipo con Gy/año, semáforo y conectividad; no toca el plano', async () => {
    const { default: MapaRF3DDialog } = await import('@/sections/dialogs/MapaRF3DDialog');
    useCanvasStore.getState().reset(planoEjemploCompleto());
    const antes = JSON.stringify(useCanvasStore.getState().floorPlan);
    render(<MapaRF3DDialog open onOpenChange={() => {}} />);
    const tabla = screen.getByTestId('tid-tabla');
    expect(screen.getByTestId('tid-beta').textContent).toMatch(/Beta · no validado/);
    expect(tabla.textContent).toMatch(/Monitor de signos vitales/);
    expect(tabla.textContent).toMatch(/Cámara de vigilancia/);
    expect(tabla.textContent).toMatch(/Router \/ punto de acceso Wi-Fi/);
    expect(tabla.textContent).not.toMatch(/Oxímetro/); // los del paciente, sólo si se piden
    fireEvent.click(screen.getByTestId('tid-incluir-paciente'));
    expect(screen.getByTestId('tid-tabla').textContent).toMatch(/Oxímetro/);
    expect(screen.getByTestId('tid-fila-monitor').textContent).toMatch(/Gy/);
    expect(screen.getByTestId('tid-leyenda').textContent).toMatch(/100 Gy/);
    expect(screen.getByTestId('bunker-modo')).toBeTruthy();
    fireEvent.click(screen.getByTestId('bunker-real'));
    expect(screen.getByTestId('bunker-estado').textContent).toMatch(/IFC: falta VITE_WEB_IFC_URL/);
    // Modelos genéricos procedurales (cama, mobiliario, baño, equipos): encendidos por omisión en «Real».
    expect((screen.getByTestId('bunker-procedurales') as HTMLInputElement).checked).toBe(true);
    expect(screen.getByTestId('bunker-estado').textContent).toMatch(/1\d modelos genéricos/);
    fireEvent.click(screen.getByTestId('bunker-procedurales'));
    expect(screen.getByTestId('bunker-estado').textContent).toMatch(/sin modelos genéricos/);
    expect(JSON.stringify(useCanvasStore.getState().floorPlan)).toBe(antes);
  });

  it('la carga de trabajo cambia la dosis: el doble de pacientes, el doble de Gy/año', async () => {
    const { default: MapaRF3DDialog } = await import('@/sections/dialogs/MapaRF3DDialog');
    useCanvasStore.getState().reset(planoEjemploCompleto());
    render(<MapaRF3DDialog open onOpenChange={() => {}} />);
    const gy = () => {
      const t = screen.getByTestId('tid-fila-monitor').querySelector('td.font-semibold')!.textContent!;
      return parseFloat(t) * (/µGy/.test(t) ? 1e-6 : /mGy/.test(t) ? 1e-3 : 1);
    };
    const a = gy();
    fireEvent.change(screen.getByTestId('tid-pacientes'), { target: { value: '200' } });
    expect(gy() / a).toBeCloseTo(2, 1);
  });
});
