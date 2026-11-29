/**
 * Convierte un modelo procedural (procedurales.ts) en mallas de Babylon bajo un TransformNode. Se usa en el modo
 * «Real» del Mapa RF 3D (cuarto de I-131 y búnker; bandera VITE_ELECTRONICA_TID_3D). Sólo se carga con import()
 * desde escenaRF3D, que ya está en un chunk aparte.
 */
import type { Scene } from '@babylonjs/core/scene';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { modeloProcedural, type OpcionesModelo, type Pieza, type RolColor, type TipoModeloProcedural } from './procedurales';

/** Colores por papel (claro / oscuro). `acento` se reemplaza por el color del semáforo si se da. */
export const COLORES_ROL: Readonly<Record<RolColor, [string, string]>> = {
  estructura: ['#e5e7eb', '#cbd5e1'],
  metal: ['#9ca3af', '#94a3b8'],
  blanco: ['#f8fafc', '#e2e8f0'],
  oscuro: ['#374151', '#1f2937'],
  pantalla: ['#0ea5e9', '#38bdf8'],
  colchon: ['#93c5fd', '#60a5fa'],
  madera: ['#c4a27a', '#a8865f'],
  ceramica: ['#f1f5f9', '#e2e8f0'],
  plastico: ['#d1d5db', '#9ca3af'],
  acento: ['#64748b', '#94a3b8'],
  plomo: ['#6b7280', '#4b5563'],
  vidrio: ['#bae6fd', '#7dd3fc'],
  alarma: ['#ef4444', '#f87171'],
  hueco: ['#94a3b8', '#64748b'],
};

export interface OpcionesConstruccion extends OpcionesModelo {
  nombre: string;
  oscuro?: boolean;
  /** Color del semáforo (hex) para las piezas `acento`. */
  acento?: string;
}

const hex = (c: string) => Color3.FromHexString(/^#[0-9a-f]{6}$/i.test(c) ? c : '#888888');

export function construirProcedural(scene: Scene, tipo: TipoModeloProcedural, padre: TransformNode | null, o: OpcionesConstruccion): { nodo: TransformNode; mallas: AbstractMesh[] } {
  const modelo = modeloProcedural(tipo, o);
  const nodo = new TransformNode(o.nombre, scene);
  if (padre) nodo.parent = padre;
  const mats = new Map<string, StandardMaterial>();
  const material = (rol: RolColor) => {
    const color = rol === 'acento' && o.acento ? o.acento : COLORES_ROL[rol][o.oscuro ? 1 : 0];
    const clave = `${rol}|${color}`;
    let m = mats.get(clave);
    if (!m) {
      m = new StandardMaterial(`${o.nombre}-m-${rol}`, scene);
      m.diffuseColor = hex(color);
      m.specularColor = rol === 'metal' || rol === 'pantalla' || rol === 'vidrio' ? new Color3(0.35, 0.35, 0.35) : new Color3(0.06, 0.06, 0.06);
      m.emissiveColor = hex(color).scale(rol === 'acento' && o.acento ? 0.4 : rol === 'pantalla' || rol === 'alarma' ? 0.5 : 0.12);
      if (rol === 'vidrio') { m.alpha = 0.55; m.backFaceCulling = false; }
      mats.set(clave, m);
    }
    return m;
  };
  const mallas = modelo.piezas.map((p: Pieza) => {
    const n = `${o.nombre}-${p.n}`;
    let mesh: AbstractMesh;
    switch (p.f) {
      case 'caja': mesh = CreateBox(n, { width: p.d[0], height: p.d[1], depth: p.d[2] }, scene); break;
      case 'cilindro': mesh = CreateCylinder(n, { diameterTop: p.d[0], height: p.d[1], diameterBottom: p.d[2], tessellation: 24 }, scene); break;
      case 'esfera': mesh = CreateSphere(n, { diameter: p.d[0], segments: 12 }, scene); break;
      case 'semiesfera': mesh = CreateSphere(n, { diameter: p.d[0], segments: 12, slice: 0.5 }, scene); break;
      case 'toro': mesh = CreateTorus(n, { diameter: p.d[0], thickness: p.d[1], tessellation: 32 }, scene); break;
    }
    mesh.position = new Vector3(...p.p);
    if (p.r) mesh.rotation = new Vector3(...p.r);
    mesh.material = material(p.c);
    mesh.parent = nodo;
    mesh.isPickable = false;
    return mesh;
  });
  return { nodo, mallas };
}
