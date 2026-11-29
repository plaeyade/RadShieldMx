# Mapa RF 3D multi-señal

Bandera **`VITE_MAPA_RF_3D`, apagada por omisión** (también en `.env.staging`). Es independiente de `VITE_MAPA_RF`
(el Mapa RF v1 de BLE, [MAPA-RF.md](MAPA-RF.md)) y no toca el motor de dosis ni el plano.
La vista 3D usa Babylon (`VITE_VISOR_3D_BABYLON`, encendida). Si Babylon está apagada, el diálogo muestra sólo los
cortes 2D.

Entrada: **Verificación → Mapa RF 3D (multi-señal)**.

Con `VITE_ELECTRONICA_TID_3D` (apagada por omisión) el mismo diálogo suma la dosis acumulada en la electrónica del cuarto
de I-131 superpuesta a la RF y el búnker «Esquemático / Real»: ver [ELECTRONICA-TID-3D.md](ELECTRONICA-TID-3D.md) y
[BUNKER-REAL-3D.md](BUNKER-REAL-3D.md).

## 1. Capas

| Capa | Frecuencia del cálculo | Emisor | Umbral (sin servicio / bueno) |
|---|---|---|---|
| LTE 700 (B28), 850 (B5), 1900 (B2), AWS (B4/B66), 2.5 GHz (B7/B41); 5G NR 3.5 GHz (n78) | bajada: 780, 881, 1960, 2140, 2655, 3450 MHz | exterior (radiobase: azimut, elevación, nivel en fachada) | RSRP −110 / −100 dBm |
| Wi-Fi 2.4 / 5 / 6 GHz | 2437 / 5500 / 6500 MHz | interior (AP, PIRE 20/23/23 dBm) | −82 / −67 dBm |
| BLE 2.4 GHz (telemetría) | 2440 MHz | interior (gateway, 0 dBm; cuerpo 10 dB) | −90 / −80 dBm |
| Telemetría médica WMTS 608–614 MHz | 611 MHz | interior (antena receptora; cuerpo 6 dB) | −95 / −85 dBm |
| Telemetría médica WMTS 1395–1400 / 1427–1432 MHz | 1413 MHz | interior | −95 / −85 dBm |
| Repetidora / DAS (celular) | banda elegible 700…3500 | interior (antena, 15 dBm) | RSRP −110 / −100 dBm |
| TV abierta UHF (canales 14–36, 470–608 MHz) | 539 MHz | exterior (torre) | −84 / −74 dBm |

Todos los valores son editables en el diálogo (posición y PIRE del emisor, azimut/elevación/nivel del exterior).
Los umbrales son convenciones de diseño, no normas. WMTS es una figura de la FCC (47 CFR Parte 95, subparte H); en
México 608–614 MHz no figura como WMTS en el CNAF del IFT: confirmar antes de instalar equipo importado. Una
repetidora celular requiere autorización del concesionario.

## 2. Modelo (`src/lib/rf/campoRF3D.ts`)

Multi-pared COST 231 en 3D, por banda:

- Interior: `P = PIRE + G_rx − [FSPL(1 m, f) + 10·n·log10(d) + Σ L_pared(f) + Σ L_losa(f)] − L_cuerpo`, con d en 3D.
- Exterior: `P = N_fachada + G_rx − Σ L_pared(f) − Σ L_losa(f) − L_cuerpo`: la onda llega de un azimut y una
  elevación. Si el rayo sale por el plafón dentro de la huella del edificio, cuenta la losa del techo.
- Una pared cuenta si el rayo cruza su traza a una altura entre 0 y la altura de la pared (por omisión, el plafón;
  `altura_m` permite mamparas).
- `L(f)` sale de `perdidaBarreraRF` (v1) evaluada a la frecuencia de la capa: ITU-R P.2040-3 Tabla 3 para dieléctricos
  (concreto, tablaroca, vidrio, ladrillo, madera), Schelkunoff con tope de fuga para plomo y acero, Marcuvitz para la
  varilla. Concreto, ladrillo y tablaroca están ajustados en P.2040 sólo de 1 GHz en adelante: a 539–881 MHz el valor
  es una extrapolación y la tabla lo marca con `*`.
- Malla: celda 0.25 m, cortes a 0.25, 0.75, …, techo − 0.25 m. Corte a cualquier altura por interpolación lineal.

Atenuación de los muros de referencia (dB, incidencia normal, tope de fuga 60 dB; `src/lib/rf/bandasRF.ts`):

| Muro | 539 | 611 | 780 | 1413 | 1960 | 2440 | 3450 | 5500 | 6500 MHz |
|---|---|---|---|---|---|---|---|---|---|
| Plomo 2 mm | 60 F | 60 F | 60 F | 60 F | 60 F | 60 F | 60 F | 60 F | 60 F |
| Concreto 150 mm | 4.6* | 5.4* | 5.3* | 8.0 | 10.0 | 11.5 | 14.4 | 20.2 | 22.8 |
| Concreto 250 mm | 6.2* | 7.3* | 7.9* | 12.4 | 15.5 | 18.0 | 23.2 | 32.7 | 37.1 |
| Vidrio 6 mm | 0.2 | 0.2 | 0.3 | 0.9 | 1.4 | 1.9 | 2.8 | 3.3 | 2.8 |
| Vidrio plomado 10 mm | 0.9 | 1.1 | 1.6 | 3.4 | 4.4 | 4.7 | 3.5 | 1.4 | 4.1 |
| Tablaroca 12.7 mm | 0.2* | 0.2* | 0.3* | 0.6 | 0.9 | 1.1 | 1.4 | 1.0 | 0.7 |

F = limitada por la fuga de juntas (supuesto: medir). Las oscilaciones del vidrio son resonancias de lámina (modelo
coherente). Lo que importa en un cuarto de I-131: **el plomo deja pasar sólo lo que fuga por juntas, en todas las
bandas**; el concreto atenúa 4–5 veces más a 5–6 GHz que a 700 MHz.

Límites (igual que v1): rayo directo, sin reflexiones ni difracción; error típico 6–10 dB. Por eso existe el modo de
mediciones.

## 3. Vista

- **Corte 2D**: heat map a la altura elegida (deslizador), muros coloreados por material, emisor o flecha de llegada,
  mediciones.
- **3D (Babylon)**: muros extruidos translúcidos, losa, emisor; modo *corte* (un plano) o *volumen* (todos los
  cortes apilados y translúcidos); cámaras iso / planta / lateral. `src/lib/rf/escenaRF3D.ts` se carga con `import()`
  al abrir el diálogo y usa módulos sueltos de `@babylonjs/core`.
- Tabla de cobertura por capa (buena / marginal / sin servicio en el volumen y en el corte) y tabla de atenuación por
  material y banda. Los muros del plano se pueden reasignar (material y espesor) sin tocar el plano.

## 4. Tiempo real: mediciones (`src/lib/rf/fusionMediciones.ts`)

- **CSV** (pegar o archivo): `x_m,y_m,z_m,rssi_dBm[,servicio]`, con `,`, `;` o tabulador; con o sin encabezado.
  Coordenadas en metros desde el origen del plano (px × escala). Sin `servicio`, se asigna a la capa visible.
- **WebSocket** del escáner (`ws://` o `wss://`): cada mensaje es un objeto JSON `{x, y, z, rssi, servicio}`, un
  arreglo de ellos, `{puntos: [...]}` o líneas CSV. Una página https sólo puede abrir `ws://localhost`; para un
  escáner en la red, usar `wss://` o un puente local.
- **Fusión**: se interpola el residuo (medido − modelo), no el nivel, así que lejos de las mediciones vuelve el
  modelo. Kriging ordinario (variograma exponencial ajustado; validación cruzada exacta dejando uno fuera, Dubrule
  1983) o IDW con radio de 3 m. El diálogo muestra el sesgo, el RMSE del modelo y el RMSE fusionado (dejando uno fuera).
- «Mediciones sintéticas» genera puntos deterministas (modelo − 6 dB al este) para probar sin escáner.

## 5. Pruebas

`src/__tests__/lib/mapaRF3D.test.ts` (21) y `src/__tests__/dialogs/MapaRF3DDialog.test.tsx` (3): bandera apagada,
catálogo de bandas, concreto creciente con f, plomo con tope, extrapolación < 1 GHz, espacio libre 3D exacto, mampara
de 1.2 m, entrada por tablaroca vs concreto, losa del techo, 700 MHz vs 3.5 GHz, corte interpolado, «Guíame» sin
modificar el plano, CSV/JSON, IDW, kriging exacto + LOO de Dubrule contra el cálculo explícito, fusión que corrige
−6 dB (RMSE de > 5 dB a < 2 dB), WebSocket simulado.

## 6. Pendiente

Trazado de rayos con reflexión/difracción (v2 del Mapa RF), varios pisos, importar muros con espesores reales desde
STEP/IFC, calibración de `n` y del tope de fuga con las mediciones, y la exportación del mapa como anexo informativo.

Onda completa y trazado de rayos (29-11-2026, banderas apagadas): fuga por juntas y puertas con FDTD
([RF-ONDA-COMPLETA-JUNTAS.md](RF-ONDA-COMPLETA-JUNTAS.md), `VITE_RF_JUNTAS_FDTD`), Sionna RT y comparación de mallas
([RF-SIONNA-RT.md](RF-SIONNA-RT.md)) y protocolo de medición ([RF-PROTOCOLO-MEDICION.md](RF-PROTOCOLO-MEDICION.md)),
los dos últimos con `VITE_RF_SIONNA_MEDICIONES`.
