/**
 * PR-05 (auditoría de protección radiológica, 31-12-2026) — la equivalencia por densidad no vale
 * para neutrones rápidos.
 *
 * Antes de este cambio `tvlTransmission`, `tvlThickness` y `exponentialThickness` tenían un
 * repliegue silencioso «estimate from density»: sin TVL tabulado estimaban TVL ≈ TVL_ref·(2.35/ρ)
 * con un TVL de referencia de FOTONES en concreto. Con una clave de energía de neutrones eso
 * producía un número sin un solo dato de neutrones de por medio, y además al revés: cuanta más
 * densidad (y menos hidrógeno), más delgado el muro.
 *
 * Reproducción con el código roto (`git stash`), ρ = 5.0 g/cm³ frente a concreto de 2.35 g/cm³,
 * K = 100 mSv/semana y P = 0.02 mSv/semana:
 *
 *   exponentialThickness(..., 'neutron')  TD-500 (ρ=5.0):   295.5 mm
 *   exponentialThickness(..., 'neutron')  concreto (ρ=2.35): 628.8 mm
 *
 * 628.8 / 295.5 = 2.128 = 5.00 / 2.35, exactamente la razón de densidades. Para neutrones rápidos
 * el sentido físico es el contrario: lo que atenúa es el hidrógeno (moderación por dispersión
 * elástica), que el concreto tiene (agua de hidratación) y el bloque Fe–Ca–Si no.
 *
 * Ahora las tres funciones LANZAN y el resultado queda bloqueado; no se inventa ninguna sección
 * eficaz ni TVL de neutrones, porque el dato no está en el repositorio.
 */
import { describe, expect, it } from 'vitest';
import { MATERIALS, type ShieldingMaterial } from '@/types/radshield';
import {
  EquivalenciaPorDensidadNoValidaError,
  esClaveNeutrones,
  exponentialThickness,
  getCalculationAuditWarnings,
  tieneDatoPropio,
  tvlThickness,
  tvlTransmission,
  verificarEquivalenciaPorDensidad,
} from '@/lib/shieldingMath';
import { sustitucionPorDensidadEnBarreraDeNeutrones } from '@/lib/ininBloquesHD';
import { MODALITIES, type Barrier } from '@/types/radshield';

/** LINAC de 6 MV: categoría `therapy`, la que exige TVL (el aviso suave sólo sale fuera de diagnóstico). */
const linac6 = MODALITIES.find((m) => m.id === 'linac-6mv')!;

const td500 = MATERIALS.find((m) => m.code === 'NIPOL500') as ShieldingMaterial;
const concreto = MATERIALS.find((m) => m.code === 'CONCRETE235') as ShieldingMaterial;
const bpe = MATERIALS.find((m) => m.code === 'BPE') as ShieldingMaterial;

const K = 100;
const P = 0.02;

describe('PR-05 · clave de energía de neutrones', () => {
  it('reconoce las claves de neutrones y sólo esas', () => {
    expect(esClaveNeutrones('neutron')).toBe(true);
    expect(esClaveNeutrones('neutrons')).toBe(true);
    expect(esClaveNeutrones('neutron_fast')).toBe(true);
    expect(esClaveNeutrones('neutrones')).toBe(true);
    expect(esClaveNeutrones('18MV')).toBe(false);
    expect(esClaveNeutrones('511keV')).toBe(false);
    expect(esClaveNeutrones('Co60')).toBe(false);
    expect(esClaveNeutrones(undefined)).toBe(false);
  });

  it('el catálogo no trae TVL de neutrones de los bloques de alta densidad', () => {
    // Es el hecho que obliga a bloquear: el dato no existe, así que no hay nada que escalar.
    expect(tieneDatoPropio(td500, 'neutron')).toBe(false);
    expect(tieneDatoPropio(concreto, 'neutron')).toBe(false);
    // El polietileno borado sí lo trae (45 mm): ese sí calcula.
    expect(tieneDatoPropio(bpe, 'neutron')).toBe(true);
  });
});

describe('PR-05 · el motor se niega a escalar por densidad en barrera de neutrones', () => {
  it('exponentialThickness lanza en vez de devolver los 295.5 mm del repliegue', () => {
    expect(() => exponentialThickness(K, P, td500, 'neutron')).toThrow(EquivalenciaPorDensidadNoValidaError);
    expect(() => exponentialThickness(K, P, concreto, 'neutron')).toThrow(EquivalenciaPorDensidadNoValidaError);
  });

  it('tvlThickness lanza', () => {
    expect(() => tvlThickness(K, P, td500, 'neutron')).toThrow(EquivalenciaPorDensidadNoValidaError);
  });

  it('tvlTransmission lanza', () => {
    expect(() => tvlTransmission(300, td500, 'neutron')).toThrow(EquivalenciaPorDensidadNoValidaError);
  });

  it('el error dice qué falta y cita la norma, sin inventar una sección eficaz', () => {
    let error: EquivalenciaPorDensidadNoValidaError | null = null;
    try {
      exponentialThickness(K, P, td500, 'neutron');
    } catch (e) {
      error = e as EquivalenciaPorDensidadNoValidaError;
    }
    expect(error).toBeInstanceOf(EquivalenciaPorDensidadNoValidaError);
    expect(error!.codigo).toBe('PR05_EQUIVALENCIA_DENSIDAD_NEUTRONES');
    expect(error!.materialCode).toBe('NIPOL500');
    expect(error!.energyKey).toBe('neutron');
    expect(error!.message).toMatch(/HIDR[ÓO]GENO/i);
    expect(error!.message).toMatch(/BLOQUEADO/);
    expect(error!.datosQueFaltan.length).toBeGreaterThanOrEqual(3);
    expect(error!.referencias).toContain('IAEA SRS-47');
    expect(error!.referencias).toContain('NCRP 151 §6');
    // Nada de números de neutrones: el mensaje no promete un espesor.
    expect(error!.message).not.toMatch(/\d+(\.\d+)?\s*mm de neutrones/);
  });
});

describe('PR-05 · lo que NO se toca', () => {
  it('con TVL propio de neutrones el cálculo sigue corriendo (polietileno borado, 45 mm)', () => {
    const t = exponentialThickness(K, P, bpe, 'neutron');
    expect(Number.isFinite(t)).toBe(true);
    expect(t).toBeGreaterThan(0);
    // x = ln(K/P)·TVL/ln10 = ln(5000)·45/ln10
    expect(t).toBeCloseTo(Math.log(K / P) * (45 / Math.log(10)), 6);
  });

  it('el repliegue por densidad de FOTONES se conserva intacto', () => {
    // TD-500 no tiene TVL de Ir-192: el repliegue de fotones sigue dando el mismo número de antes.
    expect(tieneDatoPropio(td500, 'Ir192')).toBe(false);
    const estTVL = 170 * (2.35 / td500.density);
    expect(exponentialThickness(K, P, td500, 'Ir192')).toBeCloseTo(Math.log(K / P) * (estTVL / Math.log(10)), 6);
    expect(tvlThickness(K, P, td500, 'Ir192')).toBeCloseTo(Math.log10(K / P) * (350 * (2.35 / td500.density)), 6);
  });

  it('ningún TVL, densidad ni material del catálogo cambia', () => {
    expect(td500.density).toBe(5.0);
    expect(concreto.density).toBe(2.35);
    expect(td500.TVL_mm).toEqual({ '6MV': 175, '10MV': 195, '15MV': 210, '18MV': 216 });
    expect(bpe.TVL_mm).toEqual({ neutron: 45 });
  });
});

describe('PR-05 · verificarEquivalenciaPorDensidad (versión que no lanza)', () => {
  it('bloquea neutrones sin dato propio y permite todo lo demás', () => {
    const bloqueada = verificarEquivalenciaPorDensidad(td500, 'neutron');
    expect(bloqueada.permitida).toBe(false);
    expect(bloqueada.motivo).toMatch(/equivalencia por densidad/i);
    expect(bloqueada.datosQueFaltan.length).toBeGreaterThan(0);

    expect(verificarEquivalenciaPorDensidad(bpe, 'neutron').permitida).toBe(true);
    expect(verificarEquivalenciaPorDensidad(td500, '18MV').permitida).toBe(true);
    expect(verificarEquivalenciaPorDensidad(td500, 'Ir192').permitida).toBe(true);
  });
});

describe('PR-05 · el aviso llega a la auditoría del cálculo', () => {
  const barrera: Barrier = {
    id: 'b-pr05', x1: 0, y1: 0, x2: 100, y2: 0, name: 'Barrera de prueba',
    barrierType: 'primary', useFactor: 1, occupancyFactor: 1,
    designGoal_mSv_per_wk: 0.02, materialCode: 'NIPOL500',
  };

  it('con clave de neutrones el aviso es de ERROR y enumera los datos que faltan', () => {
    const avisos = getCalculationAuditWarnings({
      barrier: barrera,
      sources: [{ id: 's1', x: 0, y: 0, modality: linac6, workload: 1, isocenterHeight_m: 1 } as never],
      scale_m_per_pixel: 0.01,
      maxKerma_mSv_per_wk: 100,
      materialCount: 1,
      samplePointCount: 3,
      materials: [td500],
      energyKey: 'neutron',
    });
    const errores = avisos.filter((a) => a.severity === 'error' && a.field.startsWith('material.NIPOL500'));
    expect(errores.length).toBe(2);
    expect(errores.some((a) => /HIDR[ÓO]GENO/i.test(a.message))).toBe(true);
    expect(errores.some((a) => /Datos que faltan/.test(a.message))).toBe(true);
    // Y NO el aviso suave de «fallback or alternate evidence may be used».
    expect(avisos.some((a) => /fallback or alternate evidence/.test(a.message))).toBe(false);
  });

  it('con una clave de fotones el aviso suave de siempre no cambia', () => {
    const avisos = getCalculationAuditWarnings({
      barrier: barrera,
      sources: [{ id: 's1', x: 0, y: 0, modality: linac6, workload: 1, isocenterHeight_m: 1 } as never],
      scale_m_per_pixel: 0.01,
      maxKerma_mSv_per_wk: 100,
      materialCount: 1,
      samplePointCount: 3,
      materials: [td500],
      energyKey: 'Ir192',
    });
    expect(avisos.some((a) => /fallback or alternate evidence/.test(a.message))).toBe(true);
    expect(avisos.filter((a) => a.severity === 'error' && a.field.startsWith('material.NIPOL500')).length).toBe(0);
  });
});

describe('PR-05 · sustitución de concreto por bloque HD en barrera de neutrones', () => {
  it('nunca es admisible y explica por qué', () => {
    const r = sustitucionPorDensidadEnBarreraDeNeutrones(2.5);
    expect(r.admisible).toBe(false);
    expect(r.motivo).toMatch(/hidrógeno/i);
    expect(r.motivo).toMatch(/EMPEORA/);
    expect(r.motivo).toMatch(/no se estima/i);
    expect(r.datosQueFaltan.some((d) => /TVL de neutrones/.test(d))).toBe(true);
    expect(r.datosQueFaltan.some((d) => /O y H/.test(d))).toBe(true);
    expect(r.referencias).toContain('IAEA SRS-47');
  });
});
