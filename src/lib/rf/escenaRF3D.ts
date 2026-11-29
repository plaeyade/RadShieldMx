/**
 * Mapa RF 3D — escena Babylon (bandera VITE_MAPA_RF_3D). Este módulo sólo se carga con import() desde
 * MapaRF3DDialog: importa @babylonjs/core por módulos sueltos (como babylonModulos.ts) para no inflar el arranque.
 *
 * Ejes: x del plano → X; y del plano → −Z (el norte del plano queda al fondo); altura → Y. Unidades: metros.
 *
 * Con VITE_ELECTRONICA_TID_3D (apagada por omisión) la escena suma: paciente y cama, los equipos electrónicos del
 * cuarto coloreados por el semáforo de dosis (TID) con un anillo por su conectividad RF, etiquetas, tema claro/oscuro
 * y el modo de búnker «Real»: modelos GLB de los equipos (la misma ruta `VITE_EQUIPO_GLB_BASE` y el mismo cargador
 * glTF que la vista 3D del búnker, `babylonModulos`) y la geometría importada del cuarto (glTF/GLB, IFC o STEP).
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
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { MallaImportada, AjusteModelo, FormatoBunker } from '@/lib/medical3D/importarBunkerReal';
import { construirProcedural } from '@/lib/modelos3d/construirProcedural';
import { MODELO_POR_FORMA, rotYHacia, type ModeloColocado } from '@/lib/modelos3d/procedurales';

export interface EquipoEscena {
  id: string;
  nombre: string;
  forma: 'monitor' | 'camara' | 'bomba' | 'pulsera' | 'gateway' | 'router' | 'oximetro' | 'tv';
  x_m: number; y_m: number; z_m: number;
  tam_m: [number, number, number];
  /** Color del semáforo de dosis. */
  color: string;
  /** Color del anillo de conectividad RF. */
  colorRF: string;
  etiqueta: string;
}

export interface GlbEquipoEscena { id: string; url: string; posicion: [number, number, number]; rotacionY: number; etiqueta: string }

export interface ModeloCuartoEscena {
  /** Identidad del modelo (nombre + tamaño + ajuste): si no cambia no se vuelve a cargar. */
  clave: string;
  formato: FormatoBunker;
  /** glTF/GLB: el archivo o su URL. */
  archivo?: File | string;
  /** IFC/STEP ya teselados. */
  mallas?: MallaImportada[];
  ajuste: AjusteModelo;
}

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
  // ── VITE_ELECTRONICA_TID_3D ──
  tema?: 'claro' | 'oscuro';
  modoBunker?: 'esquematico' | 'real';
  paciente?: { x_m: number; y_m: number; z_m: number; etiqueta: string };
  equipos?: EquipoEscena[];
  glbEquipos?: GlbEquipoEscena[];
  modeloCuarto?: ModeloCuartoEscena | null;
  /**
   * Modo «Real»: dibujar los equipos, la cama y el mobiliario con los modelos genéricos procedurales
   * (src/lib/modelos3d, propios, sin licencia de terceros; manifiesto en src/data/modelos3d/manifiesto.json).
   */
  procedurales?: boolean;
  /** Mobiliario y equipos del búnker sin GLB (p. ej. la gammacámara) a dibujar con modelos procedurales. */
  mobiliario?: ModeloColocado[];
}

export interface EscenaRF3D {
  actualizar(d: DatosEscenaRF): void;
  vista(tipo: 'iso' | 'planta' | 'lateral'): void;
  dispose(): void;
}

const hex = (c: string) => Color3.FromHexString(/^#[0-9a-f]{6}$/i.test(c) ? c : '#888888');

export function crearEscenaRF3D(canvas: HTMLCanvasElement, inicial: DatosEscenaRF, alEstadoReal?: (texto: string) => void): EscenaRF3D {
  const engine = new Engine(canvas, true, { preserveDrawingBuffer: true, stencil: true, antialias: true }, true);
  const scene = new Scene(engine);
  const camara = new ArcRotateCamera('cam-rf', -Math.PI / 3, Math.PI / 3.2, 14, Vector3.Zero(), scene);
  camara.attachControl(canvas, true);
  camara.wheelDeltaPercentage = 0.02;
  camara.lowerRadiusLimit = 1;
  const luz = new HemisphericLight('luz-rf', new Vector3(0.3, 1, 0.2), scene);
  luz.intensity = 0.95;
  let raiz = new TransformNode('rf-raiz', scene);
  // Lo cargado del modo «Real» vive aparte: no se vuelve a pedir en cada actualización de los cortes.
  let raizReal = new TransformNode('rf-raiz-real', scene);
  let claveReal = '';
  let centro = Vector3.Zero();
  let tam = 10;

  const material = (nombre: string, color: string, o: { alfa?: number; emisivo?: number } = {}) => {
    const m = new StandardMaterial(nombre, scene);
    m.diffuseColor = hex(color); m.specularColor = new Color3(0.08, 0.08, 0.08);
    m.emissiveColor = hex(color).scale(o.emisivo ?? 0.25);
    if (o.alfa !== undefined) { m.alpha = o.alfa; m.backFaceCulling = false; }
    return m;
  };

  const etiqueta = (nombre: string, texto: string, pos: Vector3, oscuro: boolean, padre: TransformNode) => {
    const lineas = texto.split('\n');
    const W = 512, H = 64 * lineas.length + 16;
    const tex = new DynamicTexture(`${nombre}-tex`, { width: W, height: H }, scene, true);
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
    ctx.fillStyle = oscuro ? 'rgba(15,23,42,0.86)' : 'rgba(255,255,255,0.9)';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = oscuro ? '#e2e8f0' : '#0f172a';
    lineas.forEach((l, i) => { ctx.font = i === 0 ? 'bold 40px sans-serif' : '34px sans-serif'; ctx.fillText(l, 14, 50 + i * 64); });
    tex.update(); tex.hasAlpha = true;
    const alto = 0.13 * lineas.length + 0.04;
    const plano = CreatePlane(nombre, { width: (alto * W) / H, height: alto }, scene);
    plano.position = pos; plano.billboardMode = Mesh.BILLBOARDMODE_ALL;
    const m = new StandardMaterial(`${nombre}-m`, scene);
    m.diffuseTexture = tex; m.emissiveTexture = tex; m.useAlphaFromDiffuseTexture = true; m.disableLighting = true; m.backFaceCulling = false;
    plano.material = m; plano.parent = padre; plano.isPickable = false; plano.renderingGroupId = 1;
    return plano;
  };

  /**
   * Equipo electrónico: en «Esquemático», primitiva etiquetada por forma; en «Real» con modelos procedurales, el modelo
   * genérico (src/lib/modelos3d) con su carcasa del color del semáforo, mirando al paciente.
   */
  const primitivaEquipo = (e: EquipoEscena, oscuro: boolean, procedural?: { paciente?: { x_m: number; y_m: number } }) => {
    const X = e.x_m, Y = e.z_m, Z = -e.y_m;
    const [w, h, d] = e.tam_m;
    const tipo = procedural ? MODELO_POR_FORMA[e.forma] : undefined;
    if (tipo) {
      const conSoporte = e.forma === 'monitor' || e.forma === 'bomba';
      const { nodo } = construirProcedural(scene, tipo, raiz, { nombre: `eq-${e.id}`, oscuro, acento: e.color, alturaCentro_m: conSoporte ? e.z_m : undefined });
      nodo.position = new Vector3(X, Y, Z);
      if (procedural?.paciente) nodo.rotation.y = rotYHacia({ x_m: e.x_m, y_m: e.y_m }, procedural.paciente);
      const anilloP = CreateTorus(`eq-${e.id}-rf`, { diameter: Math.max(w, d) + 0.22, thickness: 0.035, tessellation: 32 }, scene);
      anilloP.position = new Vector3(X, Y - h / 2 - 0.04, Z);
      anilloP.material = material(`eq-${e.id}-rf-m`, e.colorRF, { emisivo: 0.8 }); anilloP.parent = raiz; anilloP.isPickable = false;
      etiqueta(`eq-${e.id}-et`, e.etiqueta, new Vector3(X, Y + h / 2 + 0.22, Z), oscuro, raiz);
      return;
    }
    const mat = material(`eq-${e.id}-m`, e.color, { emisivo: 0.45 });
    const piezas: AbstractMesh[] = [];
    const caja = (n: string, ww: number, hh: number, dd: number, p: Vector3, m = mat) => { const b = CreateBox(n, { width: ww, height: hh, depth: dd }, scene); b.position = p; b.material = m; b.parent = raiz; piezas.push(b); return b; };
    const poste = (n: string, x: number, z: number, alto: number) => { const c = CreateCylinder(n, { height: alto, diameter: 0.035 }, scene); c.position = new Vector3(x, alto / 2, z); c.material = material(`${n}-m`, '#94a3b8'); c.parent = raiz; piezas.push(c); };
    switch (e.forma) {
      case 'monitor': caja(`eq-${e.id}`, w, h, d, new Vector3(X, Y, Z)); poste(`eq-${e.id}-poste`, X, Z, Y - h / 2); break;
      case 'bomba': caja(`eq-${e.id}`, w, h, d, new Vector3(X, Y, Z)); poste(`eq-${e.id}-poste`, X, Z + d, 1.9); break;
      case 'camara': {
        const c = CreateCylinder(`eq-${e.id}`, { height: d, diameter: w }, scene); c.rotation.x = Math.PI / 2.6; c.position = new Vector3(X, Y, Z); c.material = mat; c.parent = raiz; piezas.push(c);
        caja(`eq-${e.id}-base`, w * 0.8, 0.03, w * 0.8, new Vector3(X, Y + w * 0.7, Z));
        break;
      }
      case 'router': caja(`eq-${e.id}`, w, h, d, new Vector3(X, Y, Z)); [-1, 1].forEach((s) => { const a = CreateCylinder(`eq-${e.id}-ant${s}`, { height: 0.16, diameter: 0.015 }, scene); a.position = new Vector3(X + s * w * 0.35, Y - 0.1, Z); a.material = mat; a.parent = raiz; piezas.push(a); }); break;
      default: caja(`eq-${e.id}`, w, h, d, new Vector3(X, Y, Z));
    }
    // Anillo de conectividad RF a los pies del equipo.
    const anillo = CreateTorus(`eq-${e.id}-rf`, { diameter: Math.max(w, d) + 0.22, thickness: 0.035, tessellation: 32 }, scene);
    anillo.position = new Vector3(X, Y - h / 2 - 0.04, Z);
    anillo.material = material(`eq-${e.id}-rf-m`, e.colorRF, { emisivo: 0.8 }); anillo.parent = raiz;
    etiqueta(`eq-${e.id}-et`, e.etiqueta, new Vector3(X, Y + h / 2 + 0.22, Z), oscuro, raiz);
    piezas.forEach((p) => { p.isPickable = false; });
  };

  const pacienteYCama = (p: NonNullable<DatosEscenaRF['paciente']>, oscuro: boolean, camaProcedural = false) => {
    const X = p.x_m, Z = -p.y_m;
    if (camaProcedural) {
      const { nodo } = construirProcedural(scene, 'cama_hospital', raiz, { nombre: 'rf-cama', oscuro });
      nodo.position = new Vector3(X + 0.15, 0, Z);
    } else {
      const cama = CreateBox('rf-cama', { width: 2.0, height: 0.55, depth: 0.95 }, scene);
      cama.position = new Vector3(X + 0.15, 0.275, Z); cama.material = material('rf-cama-m', oscuro ? '#cbd5e1' : '#e2e8f0'); cama.parent = raiz;
    }
    const torso = CreateCylinder('rf-paciente', { height: 1.45, diameter: 0.36 }, scene);
    torso.rotation.z = Math.PI / 2; torso.position = new Vector3(X + 0.2, p.z_m, Z); torso.material = material('rf-paciente-m', '#a855f7', { emisivo: 0.6 }); torso.parent = raiz;
    const cabeza = CreateSphere('rf-paciente-cabeza', { diameter: 0.24, segments: 12 }, scene);
    cabeza.position = new Vector3(X - 0.68, p.z_m + 0.04, Z); cabeza.material = torso.material; cabeza.parent = raiz;
    etiqueta('rf-paciente-et', p.etiqueta, new Vector3(X, p.z_m + 0.55, Z), oscuro, raiz);
  };

  const cargarReal = (d: DatosEscenaRF) => {
    const glbs = d.glbEquipos ?? [], cuarto = d.modeloCuarto ?? null;
    const clave = JSON.stringify([glbs.map((g) => [g.url, g.posicion, g.rotacionY]), cuarto?.clave ?? '']);
    if (clave === claveReal) return;
    claveReal = clave;
    raizReal.dispose(false, true);
    raizReal = new TransformNode('rf-raiz-real', scene);
    const nodo = raizReal;
    if (!glbs.length && !cuarto) {
      alEstadoReal?.(d.procedurales !== false
        ? 'Real: modelos genéricos (para GLB de equipo configura VITE_EQUIPO_GLB_BASE; el cuarto se importa en glTF/GLB, IFC o STEP)'
        : 'Real: sin modelos (configura VITE_EQUIPO_GLB_BASE o importa el cuarto)');
      return;
    }
    alEstadoReal?.('Real: cargando modelos…');
    const tareas: Promise<string>[] = [];
    if (glbs.length) {
      tareas.push(import('@/lib/medical3D/babylonModulos').then(async ({ babylon }) => {
        let ok = 0;
        for (const g of glbs) {
          try {
            const r = await babylon.ImportMeshAsync(g.url, scene);
            if (nodo.isDisposed()) return '';
            const t = new TransformNode(`glb-${g.id}`, scene);
            t.position = new Vector3(...g.posicion); t.rotation.y = g.rotacionY; t.parent = nodo;
            r.meshes.filter((m) => !m.parent).forEach((m) => { m.parent = t; });
            ok++;
          } catch { /* sin el GLB: queda la primitiva */ }
        }
        return `${ok}/${glbs.length} GLB de equipo`;
      }));
    }
    if (cuarto) {
      const a = cuarto.ajuste;
      const t = new TransformNode('rf-cuarto-importado', scene);
      // Escena: X este, Y arriba, Z norte (Z = −y del plano), sistema izquierdo. Las mallas IFC/STEP vienen en
      // convención derecha +Y arriba (norte = −Z): se refleja Z. El cargador glTF de Babylon ya pasa a izquierdo
      // con (x, y, z) → (−x, y, z): se gira 180° para que el +Z (sur) del glTF quede al sur del plano.
      const esGltf = cuarto.formato === 'gltf';
      t.parent = nodo; t.scaling = new Vector3(a.escala, a.escala, esGltf ? a.escala : -a.escala);
      t.rotation.y = (a.giro_deg * Math.PI) / 180 + (esGltf ? Math.PI : 0);
      t.position = new Vector3(a.dx_m, a.dz_m, -a.dy_m);
      if (cuarto.formato === 'gltf' && cuarto.archivo) {
        const archivo = cuarto.archivo;
        tareas.push(import('@/lib/medical3D/babylonModulos').then(async ({ babylon }) => {
          const nombre = typeof archivo === 'string' ? archivo : archivo.name;
          const r = await babylon.ImportMeshAsync(archivo, scene, { pluginExtension: nombre.toLowerCase().endsWith('.gltf') ? '.gltf' : '.glb' });
          r.meshes.filter((m) => !m.parent).forEach((m) => { m.parent = t; });
          return `cuarto glTF (${r.meshes.length} mallas)`;
        }).catch((e: Error) => `cuarto: ${e.message}`));
      } else if (cuarto.mallas?.length) {
        cuarto.mallas.forEach((m, i) => {
          const mesh = new Mesh(`cuarto-${i}`, scene);
          const vd = new VertexData();
          vd.positions = m.posiciones; vd.indices = m.indices;
          if (m.normales) vd.normals = m.normales; else { const n: number[] = []; VertexData.ComputeNormals(m.posiciones, m.indices, n); vd.normals = n; }
          vd.applyToMesh(mesh);
          const mm = new StandardMaterial(`cuarto-${i}-m`, scene);
          mm.diffuseColor = new Color3(m.color[0], m.color[1], m.color[2]); mm.alpha = Math.min(m.color[3], 0.85); mm.backFaceCulling = false;
          mesh.material = mm; mesh.parent = t; mesh.isPickable = false;
        });
        tareas.push(Promise.resolve(`cuarto ${cuarto.formato.toUpperCase()} (${cuarto.mallas.length} mallas)`));
      }
    }
    Promise.all(tareas).then((r) => { if (!nodo.isDisposed()) alEstadoReal?.(`Real: ${r.filter(Boolean).join(' · ') || 'sin modelos'}`); });
  };

  const construir = (d: DatosEscenaRF) => {
    const oscuro = d.tema === 'oscuro';
    scene.clearColor = oscuro ? new Color4(0.06, 0.09, 0.16, 1) : new Color4(0.97, 0.98, 0.99, 1);
    luz.groundColor = oscuro ? new Color3(0.25, 0.28, 0.34) : new Color3(0.55, 0.58, 0.62);
    const real = d.modoBunker === 'real';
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
    mPiso.diffuseColor = oscuro ? new Color3(0.2, 0.23, 0.29) : new Color3(0.86, 0.88, 0.9); mPiso.specularColor = Color3.Black();
    piso.material = mPiso; piso.parent = raiz;
    // Muros extruidos con su espesor y color por material. En «Real» con cuarto importado sólo queda su traza.
    const hayCuarto = real && !!d.modeloCuarto;
    for (const w of d.paredes) {
      const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) * e;
      if (L < 1e-3) continue;
      const alto = hayCuarto ? 0.04 : d.techo_m;
      const caja = CreateBox(`rf-muro-${w.id}`, { width: L, height: alto, depth: Math.max(0.03, w.espesor_m) }, scene);
      caja.position = new Vector3((X(w.x1) + X(w.x2)) / 2, alto / 2, (Z(w.y1) + Z(w.y2)) / 2);
      caja.rotation.y = -Math.atan2(Z(w.y2) - Z(w.y1), X(w.x2) - X(w.x1));
      const m = new StandardMaterial(`rf-m-muro-${w.id}`, scene);
      m.diffuseColor = hex(w.color); m.alpha = hayCuarto ? 0.9 : w.alfa; m.specularColor = new Color3(0.1, 0.1, 0.1);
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
    const conProcedurales = real && d.procedurales !== false;
    if (d.paciente) pacienteYCama(d.paciente, oscuro, conProcedurales);
    const proc = conProcedurales ? { paciente: d.paciente ? { x_m: d.paciente.x_m, y_m: d.paciente.y_m } : undefined } : undefined;
    (d.equipos ?? []).forEach((eq) => primitivaEquipo(eq, oscuro, proc));
    if (conProcedurales) {
      (d.mobiliario ?? []).filter((m) => m.tipo !== 'cama_hospital' || !d.paciente).forEach((m) => {
        const { nodo } = construirProcedural(scene, m.tipo, raiz, { nombre: `mob-${m.id}`, oscuro });
        nodo.position = new Vector3(m.x_m, m.z_m, -m.y_m);
        nodo.rotation.y = m.rotY;
        if (m.etiqueta) etiqueta(`mob-${m.id}-et`, m.etiqueta, new Vector3(m.x_m, m.z_m + 0.45, -m.y_m), oscuro, raiz);
      });
    }
    if (real) { raizReal.setEnabled(true); cargarReal(d); } else raizReal.setEnabled(false);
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
