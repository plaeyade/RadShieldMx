/**
 * Mapa RF 3D — escena Babylon (bandera VITE_MAPA_RF_3D). Este módulo sólo se carga con import() desde
 * MapaRF3DDialog: importa @babylonjs/core por módulos sueltos (como babylonModulos.ts) para no inflar el arranque.
 *
 * Ejes: x del plano → X; y del plano → −Z (el norte del plano queda al fondo); altura → Y. Unidades: metros.
 */
import { Engine } from '@babylonjs/core/Engines/engine';
import { Scene } from '@babylonjs/core/scene';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';

export interface DatosEscenaRF {
  escala_m_px: number;
  techo_m: number;
  paredes: { id: string; x1: number; y1: number; x2: number; y2: number; espesor_m: number; color: string; alfa: number }[];
  /** Cortes a dibujar: imagen RGBA (nx × ny) y su altura. */
  cortes: { z_m: number; imagen: ImageData; alfa: number }[];
  /** Rectángulo de la malla (px del plano). */
  malla: { x0: number; y0: number; ancho_px: number; alto_px: number };
  emisores: { x: number; y: number; z_m: number; color: string; etiqueta: string }[];
  mediciones: { x_m: number; y_m: number; z_m: number; color: string }[];
}

export interface EscenaRF3D {
  actualizar(d: DatosEscenaRF): void;
  vista(tipo: 'iso' | 'planta' | 'lateral'): void;
  dispose(): void;
}

const hex = (c: string) => Color3.FromHexString(c.length === 7 ? c : '#888888');

export function crearEscenaRF3D(canvas: HTMLCanvasElement, inicial: DatosEscenaRF): EscenaRF3D {
  const engine = new Engine(canvas, true, { preserveDrawingBuffer: true, stencil: true, antialias: true }, true);
  const scene = new Scene(engine);
  scene.clearColor = new Color4(0.97, 0.98, 0.99, 1);
  const camara = new ArcRotateCamera('cam-rf', -Math.PI / 3, Math.PI / 3.2, 14, Vector3.Zero(), scene);
  camara.attachControl(canvas, true);
  camara.wheelDeltaPercentage = 0.02;
  camara.lowerRadiusLimit = 2;
  const luz = new HemisphericLight('luz-rf', new Vector3(0.3, 1, 0.2), scene);
  luz.intensity = 0.95;
  luz.groundColor = new Color3(0.55, 0.58, 0.62);
  let raiz = new TransformNode('rf-raiz', scene);
  let centro = Vector3.Zero();
  let tam = 10;

  const construir = (d: DatosEscenaRF) => {
    raiz.dispose(false, true);
    raiz = new TransformNode('rf-raiz', scene);
    const e = d.escala_m_px;
    const X = (x: number) => x * e, Z = (y: number) => -y * e;
    const gx = X(d.malla.x0), gz = Z(d.malla.y0), gw = d.malla.ancho_px * e, gd = d.malla.alto_px * e;
    centro = new Vector3(gx + gw / 2, d.techo_m / 2, gz - gd / 2);
    tam = Math.max(gw, gd, d.techo_m);
    const piso = CreateGround('rf-piso', { width: gw, height: gd }, scene);
    piso.position = new Vector3(gx + gw / 2, -0.01, gz - gd / 2);
    const mPiso = new StandardMaterial('rf-m-piso', scene);
    mPiso.diffuseColor = new Color3(0.86, 0.88, 0.9); mPiso.specularColor = Color3.Black();
    piso.material = mPiso; piso.parent = raiz;
    // Muros extruidos con su espesor y color por material.
    for (const w of d.paredes) {
      const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) * e;
      if (L < 1e-3) continue;
      const caja = CreateBox(`rf-muro-${w.id}`, { width: L, height: d.techo_m, depth: Math.max(0.03, w.espesor_m) }, scene);
      caja.position = new Vector3((X(w.x1) + X(w.x2)) / 2, d.techo_m / 2, (Z(w.y1) + Z(w.y2)) / 2);
      caja.rotation.y = -Math.atan2(Z(w.y2) - Z(w.y1), X(w.x2) - X(w.x1));
      const m = new StandardMaterial(`rf-m-muro-${w.id}`, scene);
      m.diffuseColor = hex(w.color); m.alpha = w.alfa; m.specularColor = new Color3(0.1, 0.1, 0.1);
      m.backFaceCulling = false;
      caja.material = m; caja.parent = raiz;
      caja.isPickable = false;
    }
    // Cortes: textura dinámica con el heat map, plano horizontal a su altura.
    d.cortes.forEach((c, i) => {
      const plano = CreateGround(`rf-corte-${i}`, { width: gw, height: gd }, scene);
      plano.position = new Vector3(gx + gw / 2, c.z_m, gz - gd / 2);
      const tex = new DynamicTexture(`rf-tex-${i}`, { width: c.imagen.width, height: c.imagen.height }, scene, false, Texture.NEAREST_SAMPLINGMODE);
      const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
      ctx.putImageData(c.imagen, 0, 0);
      tex.update();
      tex.hasAlpha = true;
      tex.wrapU = Texture.CLAMP_ADDRESSMODE; tex.wrapV = Texture.CLAMP_ADDRESSMODE;
      const m = new StandardMaterial(`rf-m-corte-${i}`, scene);
      m.diffuseTexture = tex; m.emissiveTexture = tex; m.useAlphaFromDiffuseTexture = true;
      m.alpha = c.alfa; m.specularColor = Color3.Black(); m.backFaceCulling = false; m.disableLighting = true;
      plano.material = m; plano.parent = raiz; plano.isPickable = false;
      plano.alphaIndex = i;
    });
    const esfera = (nombre: string, x: number, y: number, z: number, diam: number, color: string): AbstractMesh => {
      const s = CreateSphere(nombre, { diameter: diam, segments: 12 }, scene);
      s.position = new Vector3(x, y, z);
      const m = new StandardMaterial(`${nombre}-m`, scene);
      m.diffuseColor = hex(color); m.emissiveColor = hex(color).scale(0.45);
      s.material = m; s.parent = raiz;
      return s;
    };
    d.emisores.forEach((em, i) => {
      esfera(`rf-emisor-${i}`, X(em.x), em.z_m, Z(em.y), 0.28, em.color);
      const poste = CreateCylinder(`rf-poste-${i}`, { height: Math.max(0.01, em.z_m), diameter: 0.04 }, scene);
      poste.position = new Vector3(X(em.x), em.z_m / 2, Z(em.y));
      const mp = new StandardMaterial(`rf-poste-m-${i}`, scene); mp.diffuseColor = hex(em.color); poste.material = mp; poste.parent = raiz;
    });
    d.mediciones.forEach((m, i) => esfera(`rf-med-${i}`, m.x_m, m.z_m, -m.y_m, 0.12, m.color));
  };

  const vista = (tipo: 'iso' | 'planta' | 'lateral') => {
    camara.target = centro.clone();
    camara.radius = tam * 1.45;
    if (tipo === 'planta') { camara.alpha = -Math.PI / 2; camara.beta = 0.0001; }
    else if (tipo === 'lateral') { camara.alpha = -Math.PI / 2; camara.beta = Math.PI / 2.05; }
    else { camara.alpha = -Math.PI / 3; camara.beta = Math.PI / 3.2; }
  };

  construir(inicial);
  vista('iso');
  engine.runRenderLoop(() => scene.render());
  const alRedimensionar = () => engine.resize();
  window.addEventListener('resize', alRedimensionar);
  return {
    actualizar: (d) => construir(d),
    vista,
    dispose: () => { window.removeEventListener('resize', alRedimensionar); engine.stopRenderLoop(); scene.dispose(); engine.dispose(); },
  };
}
