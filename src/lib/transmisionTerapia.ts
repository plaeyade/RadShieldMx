/**
 * Transmisión de banda ancha de I-131, Lu-177 y Tc-99m (ajuste de Archer), para la malla de dosis y la
 * animación del I-131 (fila 125). Hasta el 08-12-2026 la malla sólo acreditaba barreras para 511 keV (PET) y
 * para estos nucleidos las ignoraba (conservador, `sinDatosBandaAncha`).
 *
 * Fuente: Shielding resources for four common radiopharmaceuticals utilized for imaging and therapy: Tc-99m,
 * F-18, I-131, and Lu-177. J Appl Clin Med Phys 2025;26(5):e70084 (doi:10.1002/acm2.70084), Tabla 2 (parámetros
 * de Archer, espesor en mm) y Tabla 3 (HVL/TVL). Licencia CC BY 4.0. Geometría de la fuente: Monte Carlo GATE,
 * fuente puntual a 1 m de una barrera de 2 m × 2 m y dosis a 1 cm de profundidad en tejido a 1.75 m de la fuente
 * (haz ancho con dispersión en la barrera; sin techo ni piso). Concreto: «NW concrete» (peso normal); acero: «514
 * steel». Sin datos de yeso para I-131 (los autores lo omiten por despreciable).
 *
 * Archer: B(x) = [(1 + β/α)·e^(α·γ·x) − β/α]^(−1/γ), x en mm.
 * Validación interna: I-131 en plomo da B(10.5 mm) ≈ 0.10, el TVL de su Tabla 3.
 */

export type MaterialTerapia = 'lead' | 'concrete' | 'iron';
export type NuclidoTerapia = 'I-131' | 'Lu-177' | 'Tc-99m';

export interface ParametrosArcher { alpha: number; beta: number; gamma: number }

export const ARCHER_TERAPIA: Record<NuclidoTerapia, Record<MaterialTerapia, ParametrosArcher>> = {
  'I-131': {
    lead: { alpha: 0.1082, beta: 0.2072, gamma: 0.5385 },
    concrete: { alpha: 0.02062, beta: -0.0122, gamma: 0.4179 },
    iron: { alpha: 0.05786, beta: -0.02574, gamma: 0.8742 },
  },
  'Lu-177': {
    lead: { alpha: 0.3855, beta: 1.071, gamma: 0.2822 },
    concrete: { alpha: 0.02477, beta: -0.01173, gamma: 0.4404 },
    iron: { alpha: 0.0797, beta: 2.243, gamma: 28.74 },
  },
  'Tc-99m': {
    lead: { alpha: 2.558, beta: 1.01, gamma: 4.344 },
    concrete: { alpha: 0.03102, beta: -0.01729, gamma: 0.3622 },
    iron: { alpha: 0.1581, beta: -0.04346, gamma: 0.2602 },
  },
};

/** HVL y TVL de I-131 (mm) de la misma fuente, Tabla 3; sirven para la prueba de coherencia. */
export const HVL_TVL_I131_MM: Record<MaterialTerapia, { hvl: number; tvl: number }> = {
  lead: { hvl: 2.48, tvl: 10.5 },
  concrete: { hvl: 69.7, tvl: 186 },
  iron: { hvl: 18.1, tvl: 50.2 },
};

export const FUENTE_TRANSMISION_TERAPIA =
  'J Appl Clin Med Phys 2025;26(5):e70084 (doi:10.1002/acm2.70084), Tablas 2 y 3; CC BY 4.0';

export function esNuclidoTerapia(n: string): n is NuclidoTerapia {
  return n === 'I-131' || n === 'Lu-177' || n === 'Tc-99m';
}

/** Transmisión de banda ancha B (0–1] del espesor `t_mm`. Espesor ≤ 0 → 1. */
export function transmisionTerapia(nuclido: NuclidoTerapia, material: MaterialTerapia, t_mm: number): number {
  if (!(t_mm > 0)) return 1;
  const { alpha, beta, gamma } = ARCHER_TERAPIA[nuclido][material];
  const r = beta / alpha;
  const base = (1 + r) * Math.exp(alpha * gamma * t_mm) - r;
  const b = Math.pow(base, -1 / gamma);
  return Math.min(1, Math.max(0, b));
}
