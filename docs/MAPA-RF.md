# Mapa RF: señal Bluetooth LE del paciente en aislamiento de I-131

Fecha: 28-11-2026. Versión 1. Bandera de compilación **`VITE_MAPA_RF`**, **apagada por omisión** (también en
`.env.staging`). Con la bandera encendida aparece **Verificación → Mapa RF (Bluetooth)**.

Para qué sirve: planear dónde va el gateway (o un repetidor) que recibe la telemetría de un dispositivo BLE de 2.4 GHz
que lleva el paciente (reloj, tensiómetro u oxímetro Withings u otro equipo BLE) durante el aislamiento por terapia con
I-131. El mapa estima el RSSI en la planta, marca las zonas muertas y los puntos calientes de señal, y propone la
ubicación del gateway fuera de la zona controlada. Una capa opcional muestra la dosis acumulada en la electrónica.

**No es un cálculo de blindaje.** Lee la geometría del plano y no la modifica. No cambia el motor de dosis: la prueba
«Guíame» (muro norte 17.96 mm Pb / 213.77 mm concreto) sigue igual.

Código: `src/lib/rf/materialesRF.ts`, `src/lib/rf/mapaRF.ts`, `src/lib/rf/radiacionYSenal.ts`,
`src/sections/dialogs/MapaRFDialog.tsx`. Pruebas: `src/__tests__/lib/mapaRF.test.ts`,
`src/__tests__/dialogs/MapaRFDialog.test.tsx`.

## 1. Conclusión: ¿la radiación del paciente afecta la señal?

**La propagación no se ve afectada de forma apreciable.** La gamma de 364 keV del I-131 ioniza el aire, pero:

- Los electrones libres se adhieren al O₂ en unos 10 ns. A 0.3 m de un paciente con 7.4 GBq (≈ 4.7 mGy/h) quedan
  unos 3·10³ electrones/m³. Para que un plasma afecte 2.4 GHz se necesitan unos 7·10¹⁶ electrones/m³ (densidad
  crítica n_c = ε₀·mₑ·ω²/e²). La fracción es de 4·10⁻¹⁴. Incluso a 5 cm del paciente queda en 10⁻¹².
- Los iones junto a la cama llegan a unos 4·10¹¹ m⁻³, cientos de veces la densidad natural. Pero cada ion pesa unas
  5·10⁴ veces lo que un electrón y no responde a 2.4 GHz.
- La radiación tampoco cambia la permitividad de los muros, del vidrio ni del cuerpo.

**Lo que sí puede afectar la radiación es la electrónica del dispositivo**, por dosis total acumulada (TID). Los
valores usan una fuente puntual sin blindaje (conservador), Γ = 0.057 µGy·m²/(MBq·h) (valor verificado de la Fase 8c),
7.4 GBq y 72 h de estancia sólo con decaimiento físico (sin eliminación biológica, también conservador):

| Distancia del dispositivo al paciente | Tasa inicial | Dosis en 72 h (T½ física 8.02 d) | Con T½ efectiva de 24 h |
|---|---|---|---|
| 5 cm (en contacto con el cuello) | 169 mGy/h | 10.7 Gy | 5.1 Gy |
| 10 cm | 42 mGy/h | 2.7 Gy | 1.3 Gy |
| 30 cm (muñeca, pecho) | 4.7 mGy/h | 0.30 Gy | 0.14 Gy |
| 1 m | 0.42 mGy/h | 0.027 Gy | 0.013 Gy |
| 2 m (gateway dentro del cuarto) | 0.11 mGy/h | 0.007 Gy | 0.003 Gy |

Los microcontroladores comerciales (COTS) probados con gamma fallaron a partir de **20 krad(Si) = 200 Gy**, y el rango
fue 20–83 krad ([INL, OSTI 1238384](https://www.osti.gov/servlets/purl/1238384)). Otras pruebas de NASA GSFC dieron
fallas en módulos comerciales entre 20 y 30 krad(Si)
([Topper et al., NSREC 2022](https://ntrs.nasa.gov/api/citations/20220010348/downloads/2022-Topper-OBryan-NSREC-poster-v5.pdf)).
El peor caso de la tabla (10.7 Gy) queda unas 20 veces por debajo. El modelo marca **precaución desde 10 Gy (1 krad)**.
Es un criterio de este modelo para piezas sin ensayo (memoria flash, fotodiodos del PPG), no un límite normativo.

Efectos secundarios posibles, que el modelo no calcula:

- Ruido en sensores ópticos: el fotodiodo del PPG puede contar fotones gamma como señal.
- **Contaminación**: el sudor y la saliva contaminan el dispositivo. Después del alta hay que tratarlo como material
  posiblemente contaminado (bolsa, medición, decaimiento). Esto pesa más que la TID.

**Lo que sí atenúa la señal a 2.4 GHz son los blindajes, el cuerpo y el agua**, como muestra la sección 2.

## 2. Pérdidas por material a 2.44 GHz

Las cifras salen de `src/lib/rf/materialesRF.ts` a incidencia normal, con las reflexiones en las caras incluidas.

| Material | Espesor | Pérdida | dB/cm internos | Modelo y fuente |
|---|---|---|---|---|
| Concreto | 100 / 150 / 200 / 300 mm | 8.1 / 11.5 / 14.8 / 21.3 dB | 0.66 | ITU-R P.2040-3, Tabla 3: η' = 5.24, σ = 0.0462·f^0.7822 S/m |
| + varilla Ø12 cada 200 / 150 mm | — | +0 dB | — | Rejilla inductiva (Marcuvitz, *Waveguide Handbook*, 1951, §5.20). Con separación ≥ λ (12.3 cm) la rejilla es transparente |
| + varilla Ø12 cada 100 / 75 / 50 mm | — | +1.5 / +3.8 / +13 dB | — | Ídem (Ø16 cada 100 mm: +2.6 dB) |
| Ladrillo | 120 mm | 3.4 dB | 0.23 | ITU-R P.2040-3: η' = 3.91, σ = 0.0238·f^0.16 |
| Tablaroca (yeso) | 12.7 mm | 1.1 dB | 0.19 | ITU-R P.2040-3: η' = 2.73, σ = 0.0085·f^0.9395 |
| Madera | 40 mm | 0.6 dB | 0.14 | ITU-R P.2040-3: η' = 1.99, σ = 0.0047·f^1.0718 |
| Vidrio | 6 mm | 2.0 dB | 0.08 | ITU-R P.2040-3: η' = 6.31, σ = 0.0036·f^1.3394 |
| **Vidrio plomado** | 10 / 20 mm | **4.7 / 0.2 dB** | 0.06 | η' = 9.5 (SCHOTT 8531, [Matmatch](https://matmatch.com/learn/material/lead-glass)). σ del vidrio común de ITU-R P.2040-3 (supuesto). Es un dieléctrico, no un metal: **casi transparente**. La pérdida oscila con el espesor porque 20 mm es media onda dentro del vidrio |
| **Plomo** (lámina) | 0.5 / 1 / 6 mm | 997 / 1 931 / 11 270 dB intrínsecos | — | Schelkunoff con σ = 4.8·10⁶ S/m. Profundidad de piel δ = 4.65 µm. Es **opaco**. El modelo aplica un **tope de fuga de 60 dB** (ver abajo) |
| Acero / metal | cualquiera | intrínseco > 1 000 dB | — | ITU-R P.2040-3 («Metal», σ = 10⁷ S/m). Mismo tope de fuga |
| **Agua** (excretas, fluidos) | 10 / 50 mm | 14.1 / 23.8 dB | 3.0 | η' = 78, η'' = 12 a 2.45 GHz y 25 °C; profundidad de penetración 1.4 cm ([Chaplin, LSBU](https://water.lsbu.ac.uk/water/microwave_water.html)) |
| **Cuerpo humano** | — | mediana 5–17 dB; peor caso 34 dB | — | IEEE 802.15-08-0434 (Kang et al., 2008), [mediciones a 2.4 GHz](https://mentor.ieee.org/802.15/dcn/08/15-08-0434-00-0006-path-loss-due-to-human-body.pdf). El modelo usa 10 dB por omisión |

Notas:

- **Tope de fuga (60 dB por omisión).** Ninguna señal BLE atraviesa 1 mm de plomo. Lo que pasa en un cuarto plomado
  pasa por las juntas entre láminas, los marcos, las cajas eléctricas, la rendija de la puerta y las penetraciones. Esa
  fuga depende de la obra, no del material, y no hay un valor publicado que la represente. El tope es un **supuesto que
  hay que medir in situ**. Se puede cambiar en el diálogo. Con 60 dB, un dispositivo de 0 dBm a 3 m llega afuera con
  unos −120 dBm, o sea sin enlace. Con 40 dB tampoco hay enlace a esa distancia (≈ −100 dBm).
- **Puertas plomadas.** Tienen la misma lámina que el muro. La fuga real está en el perímetro de la puerta. En la v1 se
  dibujan como muro de plomo; las rendijas quedan en la hoja de ruta (§6).
- **Excretas y evacuaciones.** El agua atenúa mucho por centímetro (≈ 3 dB/cm, por eso calienta el horno de
  microondas). Pero los volúmenes son pequeños y casi nunca quedan entre el paciente y el gateway: el inodoro, los
  contenedores y los tanques de decaimiento están en el baño o en el sótano. Su efecto en el mapa es **mínimo**. Lo que
  pesa cuando el paciente está en el baño son las paredes del baño y su propio cuerpo. El cuerpo es en su mayor parte
  agua, y por eso su pérdida es alta.
- NIST midió concreto, ladrillo, bloque, vidrio, madera y concreto armado de 0.5 a 2 GHz y de 3 a 8 GHz
  ([NISTIR 6055, Stone 1997](https://nvlpubs.nist.gov/nistpubs/Legacy/IR/nistir6055.pdf)), pero no cubre 2.4 GHz. Por
  eso el catálogo usa ITU-R P.2040-3, que es continuo en frecuencia.

## 3. Modelo de propagación (v1: multi-pared)

```
PL(d)  = FSPL(d0) + 10·n·log10(d/d0) + Σ L_pared        (COST 231 multi-wall, L_c = 0)
RSSI   = P_tx + G_tx + G_rx − PL − L_cuerpo
FSPL(1 m, 2.44 GHz) = 20·log10(4π·f/c) = 40.2 dB
```

- **Multi-pared de COST 231.** La pérdida es la de espacio libre más la de cada pared que cruza el rayo directo
  ([descripción en Altair WinProp](https://help.altair.com/Winprop/topics/winprop/user_guide/propagation_methods/propgation_models_indoor_mw.htm)).
  En COST 231 los L_pared son coeficientes ajustados a mediciones. Aquí se calculan con la física de cada material
  (§2), porque los muros de un cuarto de aislamiento no se parecen a los de una oficina.
- **n = 2 por omisión**: espacio libre más paredes explícitas. Si las paredes no se dibujan, ITU-R P.1238 usa
  `L = 20·log f + N·log d + L_f(n) − 28` con N = 28 (residencial) a 30 (oficina) en 1.8–2 GHz
  ([P.1238-3, Tabla 2](https://www.itu.int/dms_pubrec/itu-r/rec/p/R-REC-P.1238-3-200304-S!!PDF-E.pdf)). El diálogo
  deja subir n (por ejemplo, a 2.5–3) para representar mobiliario y personas.
- **Enlace por omisión.** P_tx = 0 dBm (típico de un wearable). Sensibilidad −90 dBm: las hojas de datos de los chips
  BLE dan −93 a −97 dBm en 1M PHY, así que se deja margen. Se exige además un **margen de 10 dB** sobre la sensibilidad
  para el desvanecimiento por sombra y multitrayecto.
- **Peor posición del paciente.** Cada fuente del plano (cama, sillón, baño) es una posición del transmisor. La celda
  toma el RSSI del peor caso.
- **Clasificación de celdas.** RSSI < sensibilidad: **zona muerta**. Entre la sensibilidad y la sensibilidad + margen:
  marginal. Por encima: buena.
- **Puntos calientes.** Son las celdas con mejor RSSI fuera de la zona controlada, separadas al menos 1 m. El primero
  es el **gateway sugerido**.
- **Repetidor interior.** Si ninguna celda exterior cumple el margen, el modelo propone un repetidor dentro de la zona:
  la celda con enlace bueno y la **menor dosis en su electrónica**. Por ejemplo, el rincón opuesto a la cama, o detrás
  del mamparo. El dato sale por cable o fibra a través de una penetración con laberinto. Así se hace en los cuartos
  plomados en la práctica.
- **Zona controlada por omisión.** Es el rectángulo que encierra todos los muros dibujados. En la v1 se edita
  dibujando los muros.
- **Espesor de cada muro.** El modelo toma, en este orden: las capas del preset (`shieldingLayers`), el espesor
  instalado, el espesor requerido que dio el cálculo o un supuesto (marcado en ámbar en la tabla). Se puede corregir
  por muro en el diálogo.

Limitaciones de la v1, que se deben comunicar a quien instala:

- Rayo directo sin ángulo de incidencia, sin difracción en esquinas y sin reflexiones.
- Los huecos de puerta que no se dibujan como muro cuentan como aire.
- El error típico de estos modelos frente a la medición es de 6 a 10 dB.

Es una guía de ubicación. **Antes de instalar hay que confirmar con una medición de RSSI** (un teléfono con una app BLE
basta).

### ¿Por qué no FEA ni onda completa?

A 2.44 GHz la longitud de onda es λ = 12.3 cm. Una simulación de onda completa (FEM o FDTD) necesita unas 10 celdas por
λ. Un cuarto de 5 × 5 × 3 m serían unos 4·10⁷ celdas: no cabe en un navegador.

Además, la incertidumbre de las entradas (mobiliario, personas, juntas del plomo, posición del dispositivo en el
cuerpo) ya produce los 6 a 10 dB de error del modelo empírico. Por eso la onda completa no mejora la decisión de dónde
poner el gateway.

FEA tampoco hace falta para la dosis en la electrónica: el kernel puntual Γ·A/d² es conservador y suficiente.

## 4. Uso

1. Construye con `VITE_MAPA_RF=true` (por ejemplo, `VITE_MAPA_RF=true npm run dev`).
2. Dibuja o importa la planta. Las fuentes del plano son las posiciones del paciente.
3. Abre **Verificación → Mapa RF (Bluetooth)**.
4. Revisa la tabla de muros. Corrige material y espesor donde diga «supuesto».
5. Ajusta P_tx y la sensibilidad según la hoja de datos del dispositivo y del gateway.
6. Lee el resultado: el gateway (azul), los puntos calientes (verde), el repetidor (morado) si hace falta, y las zonas
   muertas (gris).
7. Opcional: activa la capa de dosis en la electrónica con la actividad y la estancia del caso. Las celdas con
   ≥ 10 Gy acumulados quedan recuadradas.

## 5. Cifras que fijan las pruebas

`src/__tests__/lib/mapaRF.test.ts` fija lo siguiente:

- FSPL a 1 m: 40.2 dB.
- Concreto: 0.6–0.72 dB/cm; 200 mm entre 12 y 20 dB.
- Yeso de 12.7 mm < 1.5 dB.
- Vidrio plomado de 10 mm < 5 dB.
- Agua: 2.7–3.4 dB/cm.
- Plomo: δ ≈ 4.7 µm; 1 mm > 1 000 dB; tope de fuga aplicado.
- Varilla: cada 100 mm entre 0.5 y 3 dB; cada 50 mm al menos 5 dB más; cada 200 mm, 0 dB.
- Ionización: n_e/n_c < 10⁻¹³ a 0.3 m de 7.4 GBq.
- TID: 0.25–0.35 Gy a 30 cm en 72 h; a 5 cm, menos de 20 Gy.
- Cuarto plomado: sin enlace afuera y repetidor en el rincón opuesto a la cama.
- Ventana de vidrio plomado: el gateway queda frente a la ventana.
- Sobre el plano de «Guíame»: corre y no modifica el plano.

## 6. Hoja de ruta del mapa RF

| Versión | Contenido | Estado |
|---|---|---|
| v1 (este PR) | Multi-pared, materiales con fuente, mapa de RSSI, zonas muertas, puntos calientes, gateway exterior / repetidor interior, capa de dosis en la electrónica | Detrás de `VITE_MAPA_RF` (apagada) |
| v1.1 | Zona controlada editable (polígono) o tomada de las regiones del plano; puertas con rendija perimetral (fuga por apertura); exportar el mapa en la memoria como anexo informativo | Pendiente |
| v2 | Trazado de rayos 2D: reflexión y transmisión por pared (coeficientes de Fresnel de P.2040-3 con ángulo) y difracción en esquinas (UTD) | Pendiente |
| v2.1 | Calibración con mediciones: importar RSSI medido (CSV) y ajustar n y el tope de fuga por mínimos cuadrados | Pendiente |
| v3 | Capa 3D (losas y plafones) y varios pisos (L_f de P.1238) | Pendiente |

El encendido en staging y producción lo autoriza el propietario en su propio PR, como las demás banderas
(docs/STAGING.md §3). Esta bandera queda fuera del calendario de visores.
