import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import AnimacionYodoPanel from './AnimacionYodoPanel';

afterEach(cleanup);

describe('panel de animación del I-131 (tarea 125)', () => {
  it('arranca en el día 0 y el deslizador lleva al día 7', () => {
    render(<AnimacionYodoPanel />);
    expect(screen.getByText(/día 0\.0 \(0 h\)/)).toBeTruthy();
    const deslizador = screen.getByLabelText('Hora tras la dosis') as HTMLInputElement;
    fireEvent.change(deslizador, { target: { value: deslizador.max } });
    expect(screen.getByText(/día 7\.0 \(168 h\)/)).toBeTruthy();
    expect(screen.getByText(/Ejemplo sintético/)).toBeTruthy();
  });
  it('reproducir avanza los cuadros', () => {
    vi.useFakeTimers();
    render(<AnimacionYodoPanel />);
    fireEvent.click(screen.getByLabelText('Reproducir'));
    act(() => { vi.advanceTimersByTime(130 * 3); });
    expect(screen.queryByText(/día 0\.0 \(0 h\)/)).toBeNull();
    vi.useRealTimers();
  });
});
