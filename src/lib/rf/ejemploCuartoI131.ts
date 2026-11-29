/**
 * Cuarto plomado de hospitalización con I-131 — geometría SINTÉTICA de ejemplo (no es de ningún cliente) para el
 * mapa RF 3D y la dosis en la electrónica (docs/ELECTRONICA-TID-3D.md). Escala 0.02 m/px:
 *
 *   y=100 ┌────────────────────┬─────────┐   al norte: otro cuarto (muro compartido)
 *         │  Cuarto I-131      │  Baño   │
 *         │  4 × 4.5 m         │ 2 × 2 m │
 *   y=200 │  cama (cabecera    ├─────────┘
 *         │  al muro oeste)    │
 *   y=325 └────────────────────┘   al sur: pasillo de enfermería (AP Wi-Fi y gateway BLE en el plafón)
 *       x=100               x=300     x=400
 *
 * Muros: concreto 150 mm + plomo 10 mm (capas laminadas); el diálogo no modifica el plano del proyecto.
 */
import type { Barrier } from '@/types/radshield';
import { NCRP_DESIGN_GOALS } from '@/lib/ncrpOccupancy';

export const ESCALA_CUARTO_I131_M_PX = 0.02;
export const NOMBRE_CUARTO_I131 = 'Cuarto plomado de I-131 (ejemplo sintético)';

/** Paciente (centro del torso) sobre la cama: 1.1 m del muro oeste, centrado en el cuarto. */
export const PACIENTE_CUARTO_I131 = { x: 155, y: 212 } as const;

const CAPAS = [{ materialCode: 'CONCRETE235', thickness_mm: 150 }, { materialCode: 'PB', thickness_mm: 10 }];

const MUROS: Pick<Barrier, 'id' | 'name' | 'x1' | 'y1' | 'x2' | 'y2'>[] = [
  { id: 'i131-oeste', name: 'Cuarto I-131 — muro oeste (exterior)', x1: 100, y1: 100, x2: 100, y2: 325 },
  { id: 'i131-norte', name: 'Cuarto I-131 — muro norte (cuarto vecino)', x1: 100, y1: 100, x2: 300, y2: 100 },
  { id: 'i131-sur', name: 'Cuarto I-131 — muro sur (pasillo)', x1: 100, y1: 325, x2: 300, y2: 325 },
  { id: 'i131-este', name: 'Cuarto I-131 — muro este (baño / servicio)', x1: 300, y1: 100, x2: 300, y2: 325 },
  { id: 'i131-bano-norte', name: 'Baño — muro norte', x1: 300, y1: 100, x2: 400, y2: 100 },
  { id: 'i131-bano-este', name: 'Baño — muro este', x1: 400, y1: 100, x2: 400, y2: 200 },
  { id: 'i131-bano-sur', name: 'Baño — muro sur', x1: 300, y1: 200, x2: 400, y2: 200 },
];

export function barrerasCuartoI131(): Barrier[] {
  return MUROS.map((m) => ({
    ...m,
    barrierType: 'nuclear',
    useFactor: 1,
    occupancyFactor: 1,
    designGoal_mSv_per_wk: NCRP_DESIGN_GOALS.public,
    materialCode: 'PB',
    shieldingLayers: CAPAS.map((c) => ({ ...c })),
    structuralElement: 'wall',
  }));
}
