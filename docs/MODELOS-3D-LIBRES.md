# Modelos 3D libres para el cuarto de I-131 y el búnker (modo «Real»)

Fecha: 29-11-2026. Bandera: `VITE_ELECTRONICA_TID_3D` (apagada por omisión; la misma del búnker «Esquemático / Real»).
Manifiesto: [`src/data/modelos3d/manifiesto.json`](../src/data/modelos3d/manifiesto.json). Código:
`src/lib/modelos3d/procedurales.ts` (datos) y `construirProcedural.ts` (Babylon).

## 1. Regla de licencias (repositorio PÚBLICO)

| Licencia del modelo | ¿Entra aquí? |
|---|---|
| Propio, hecho en código (procedural) | **Sí** (sin derechos de terceros) |
| CC0 1.0 | Sí, sin atribución (se registra igual en el manifiesto) |
| CC-BY 4.0 | Sí, con atribución: autor, título, enlace y licencia en este documento y en el manifiesto |
| CC-BY-SA | Sólo si se acepta compartir el modelo derivado con la misma licencia; preferible evitarlo |
| CC-BY-NC, CC-BY-ND, «Standard/Editorial» de Sketchfab, sin licencia explícita | **No** |
| GLB licenciados de `plaeyade/3D-Models` («NO subir a repositorios públicos») | **No**: se sirven desde `VITE_EQUIPO_GLB_BASE` (privado) |

Además, **nada con marca, logotipo o copia del diseño de un fabricante**, aunque el archivo tenga licencia libre
(diseño industrial y marcas son derechos aparte de la licencia del archivo).

## 2. Qué se integró: 20 modelos genéricos procedurales

Todos propios (piezas simples con medidas típicas), sin marca, registrados en el manifiesto con fecha 29-11-2026,
`atribucionRequerida: false` y `redistribuible: true`.

| Modelo | Uso | Medidas (ancho × alto × fondo, m) |
|---|---|---|
| Gammacámara SPECT de doble cabezal | búnker / sala de gammacámara | 2.15 × 1.90 × 2.40 (isocentro a 1.0 m) |
| Cama hospitalaria eléctrica | cuarto I-131 | 2.17 × 1.00 × 0.95 (colchón a 0.70 m) |
| Buró, silla de visita, mesa, mesa puente | cuarto / pasillo | ver manifiesto |
| Monitor de signos vitales (con pedestal rodable) | cuarto | 0.32 × 0.285 × 0.125 |
| Bomba de infusión (con atril) | cuarto | 0.20 × 0.25 × 0.21 |
| Oxímetro, pulsera de telemetría | paciente | — |
| Cámara de vigilancia (domo), TV de pared | cuarto | — |
| Punto de acceso Wi-Fi de techo, gateway BLE | pasillo o cuarto | — |
| Monitor de área de radiación, contaminómetro con sonda pancake, medidor de tasa de dosis (cámara de ionización) | cuarto / control / egreso | — |
| Sanitario, lavabo de pedestal | baño del cuarto I-131 | — |
| Mampara plomada rodable | cuarto | 0.75 × 1.58 × 0.45 |

**Integración** (Mapa RF 3D → Búnker → *Real*; casilla «Modelos genéricos», encendida por omisión):

- Los equipos electrónicos del cuarto se dibujan con su modelo; la **carcasa toma el color del semáforo de dosis**
  (TID), conservan el anillo de conectividad RF y su etiqueta, y miran al paciente.
- La cama genérica sustituye a la caja; alrededor del paciente se colocan buró, silla y mesa puente. En el cuarto de
  ejemplo se agregan el baño (sanitario, lavabo), la mampara junto a la puerta, el monitor de área y, en el pasillo, la
  mesa de enfermería con el contaminómetro y la cámara de ionización.
- En el búnker, cada fuente del plano que sea **gammacámara / SPECT** se dibuja con la gammacámara genérica.
  Corrección incluida: antes una «Gammacámara» caía en la modalidad «gamma» y se le asignaba el GLB del **Gamma Knife**
  (`modeloGlbParaEquipo`); ahora no.
- Con un cuarto escaneado importado (ver `docs/METODOLOGIA-LIDAR.md`) se pueden apagar los genéricos.
- Nada de esto cambia el cálculo de blindaje, dosis ni RF.

Pruebas: `src/__tests__/lib/modelosProcedurales.test.ts` (caja envolvente = medidas declaradas ±2 cm, apoyo en el
piso, sin choques entre muebles, cada mueble en su recinto, construcción en Babylon `NullEngine`, manifiesto completo)
y `src/__tests__/dialogs/MapaRF3DElectronicaTID.test.tsx` (casilla y conteo).

## 3. Fuentes externas evaluadas (no integradas)

| Fuente | Licencia general | Estado al 29-11-2026 |
|---|---|---|
| Poly Haven | CC0 en todo el catálogo | no integrado: el acceso a la página quedó bloqueado en esta sesión; además no tiene equipo médico |
| Kenney | CC0 por paquete | no integrado (acceso bloqueado); estilo low-poly de juego |
| Sketchfab (CC0 / CC-BY) | por modelo | no integrado: requiere revisar autor y licencia uno por uno y descartar copias de equipos de marca |
| NIH 3D | por modelo (CC-BY / CC0) | no integrado; útil para un maniquí anatómico del paciente |
| Smithsonian Open Access | CC0 en lo marcado | no integrado; colección histórica |

Ningún modelo de terceros se marcó como verificado sin haberlo revisado modelo por modelo. Si el Dr. quiere más
realismo (texturas, curvas), el camino es: elegir el modelo, guardar captura de la página con autor y licencia, agregarlo
al manifiesto con `tipo: "externo"` y su atribución, y ponerlo en `public/modelos/` (hay que exceptuarlo de la regla
`*.glb` de `.gitignore`).
