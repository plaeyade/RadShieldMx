# Fuga de RF por juntas y puertas: onda completa (FDTD) como corrección local del Mapa RF 3D

Bandera **`VITE_RF_JUNTAS_FDTD`, apagada por omisión** (también en `.env.staging`). Requiere `VITE_MAPA_RF_3D`.
Con la bandera apagada el diálogo queda exactamente como antes. No toca el motor de dosis ni el plano.

## 1. Por qué

El plomo y el acero son opacos a la RF: con 1 mm de plomo la absorción de Schelkunoff supera 1 000 dB. Lo que entra a
un cuarto plomado entra por las **juntas**: rendija de la puerta, traslape entre la hoja y el marco, umbral sin plomo
y pasacables. El modelo multi-pared (COST 231 con ITU-R P.2040-3) lo resumía en un «tope de fuga» de 60 dB por muro,
que era un supuesto. Este módulo lo sustituye por un cálculo de onda completa **sólo** en el dominio pequeño alrededor
de cada junta, que es donde el trazado de rayos y el multi-pared no sirven: el gap (1–10 mm) es mucho menor que la
longitud de onda (123 mm a 2.44 GHz).

## 2. Qué se calcula

`herramientas/rf_onda_completa/fdtd_juntas.py` (código propio; Meep y openEMS son GPL y no se usan) resuelve las
ecuaciones de Maxwell en la sección transversal de la junta con el método de Yee (FDTD 2D, CPML de Roden y Gedney con
CFS, conductor perfecto en escalera, periodicidad lateral para la onda plana) y un pulso de 0.4–7 GHz. De una sola
corrida por geometría salen todas las bandas del mapa.

La magnitud es el **ancho de transmisión por metro de junta**:

    σ_w(f) = potencia transmitida por metro de junta / densidad de potencia incidente        [m]

Por un metro de junta pasa la misma potencia que cae sobre una franja de σ_w de ancho. Para un muro de área A con
juntas de longitud total ℓ: T ≈ Σ σ_w·ℓ / A y la pérdida equivalente es L = −10·log10(T).

Polarizaciones:

- **TE** (E perpendicular a los bordes): la rendija es una guía de placas paralelas con modo TEM, **sin frecuencia de
  corte**. Es la que fuga. Resuena cuando la profundidad ≈ n·λ/2; en resonancia σ_w ≈ λ/π (Takakura, *Phys. Rev.
  Lett.* 86:5601, 2001, DOI 10.1103/PhysRevLett.86.5601), el máximo físico de un canal monomodo en 2D.
- **TM** (E paralelo): guía bajo corte para gap < λ/2; decae como exp(−α·D), α = √((π/w)² − k²).

La tabla guarda las dos; el mapa usa el promedio (polarización aleatoria) y un promedio en ±5 % de la frecuencia, que
representa la variación real del gap a lo largo de la puerta y quita picos de resonancia irreales.

Geometrías de la tabla (`src/data/rf/fugaJuntasFDTD.json`, 30 casos, 48 KB):

| Tipo | Qué representa | Parámetros |
|---|---|---|
| `rendija` | canal recto de ancho «gap» y profundidad «prof» en un conductor | gap 1, 2, 3, 5, 10 mm × prof 2 (lámina sola), 10 y 50 mm (canto de puerta) |
| `traslape` | hoja de puerta plomada que traslapa la lámina del marco, separadas «gap», en un recorrido de «traslape» | gap 1–10 mm × traslape 10, 25 y 50 mm; láminas de 2 mm |
| `pasacables` | tubo circular (no está en la tabla) | analítico: agujero de Bethe × atenuación de la guía circular bajo corte (TE11); con cable que lo atraviesa, área geométrica (modo TEM, conservador) |

`herramientas/rf_onda_completa/fdtd3d_abertura.py` es el FDTD **3D** de una abertura rectangular (ducto, pasacables
cuadrado, rendija corta). Sirve para comprobar la fórmula del pasacables y para geometrías que la tabla no cubre.

## 3. Cómo entra al mapa (`src/lib/rf/fugaJuntas.ts`)

Cada junta se parte en tramos de ≤ 0.25 m. Cada tramo es una fuente secundaria:

    P_rx(q) = P_inc,iso + 10·log10(4π·A_t/λ²) + 10·log10(4·cos θ) − [FSPL(d0) + 10·n·log10(r/d0)] − Σ L(otros muros) − L_cuerpo

- `P_inc,iso`: el nivel que recibiría una antena isotrópica justo del lado iluminado de la junta (el mismo modelo, sin
  el muro de la junta). Se evalúa en los dos lados y cada lado radia hacia el contrario, así que funciona con el
  emisor dentro o fuera del cuarto.
- `A_t = σ_w·ℓ_tramo` (o el área del pasacables).
- `4·cos θ`: patrón de una abertura en un plano conductor (integra 1 en el hemisferio).
- La potencia de los tramos y la del campo multi-pared se suman de forma incoherente.

El panel «Juntas y puertas» del diálogo muestra cada junta (muro, tipo, gap, profundidad o traslape, largo, σ_w, A_t y
nivel incidente), la **pérdida equivalente de cada muro** frente al tope supuesto y cuántas celdas suben ≥ 3 dB. Trae
las juntas de una puerta de ejemplo en el cuarto plomado sintético. Con juntas explícitas conviene subir el tope de
fuga del muro a ≥ 90 dB para no contar la fuga dos veces.

## 4. Validación (pytest local; GitHub Actions no se usa)

`herramientas/rf_onda_completa/pruebas/test_fdtd_juntas.py`:

| Prueba | Referencia | Resultado |
|---|---|---|
| TM bajo corte: rendija 5 mm, profundidad 4 → 10 mm, 2.44 GHz | −8.686·α·ΔD = −32.6 dB | dentro de ±3 dB |
| TEM, rendija 2 mm × 50 mm | resonancia cerca de c/2D, pico ≈ λ/π; nunca > λ/π | pico entre 2.3 y 3.1 GHz, > 0.4·λ/π; ≤ 1.15·λ/π en 0.4–7 GHz |
| Convergencia de malla (rendija 2 × 10 mm) | gap/2 frente a gap/4 | < 0.3 dB en 0.6–6.5 GHz |
| Ancho lateral (45 frente a 90 mm) | — | < 0.1 dB |
| Criterio de parada (energía < 10⁻⁶ frente a 10⁻¹⁰) | — | < 0.03 dB |
| Tabla | 30 casos; σ crece con el gap; TM < TE | sí |

FDTD 3D (`fdtd3d_abertura.py`), ducto de 40 × 40 mm (celda 2.1 mm, 0.3–0.4 M celdas, 45–71 s por corrida aquí):

| Largo del ducto | 1.41 GHz | 2.44 GHz | 5.0 GHz (sobre el corte de 3.75 GHz) |
|---|---|---|---|
| 20 mm | −24.6 dB | −10.3 dB | +0.5 dB |
| 60 mm | −49.9 dB | −30.8 dB | +0.5 dB |
| Diferencia FDTD 3D | −25.3 dB | −20.5 dB | 0 |
| Guía TE10 bajo corte, −8.686·α·40 mm | −25.3 dB | −20.7 dB | 0 (propaga) |

(dB respecto al área geométrica). La prueba `test_fdtd3d_ducto_bajo_corte` lo repite si `RF_PRUEBAS_LENTAS=1`.

## 5. Resultados en el cuarto de ejemplo (sintético)

Muro sur de 4 × 3 m (12 m²) con una puerta de 1.0 × 2.1 m: traslape de 25 mm con gap de 3 mm en jambas y cabezal, y
umbral sin plomo con una rendija de 8 mm.

| f (GHz) | 0.61 | 0.78 | 1.41 | 2.44 | 3.45 | 5.0 | 5.5 | 6.5 |
|---|---|---|---|---|---|---|---|---|
| Pérdida equivalente del muro (dB) | 35.0 | 35.5 | 35.3 | 28.1 | 30.3 | 26.0 | 28.3 | 30.9 |

Es decir, **la puerta deja el muro plomado en 26–36 dB, no en 60**. Con el AP de Wi-Fi a 1 m del muro en el pasillo,
la mediana dentro del cuarto (corte a 1.25 m) pasa de −92 dBm (tope de 60 dB) a −62 dBm (2.4 GHz) y de −96 a −63 dBm
(5 GHz). BLE con 10 dB de cuerpo pasa de −122 a −92 dBm: 31 % de celdas marginales y 69 % sin servicio. Para cerrar la
puerta a la RF (si se busca lo contrario) sirven un umbral plomado o un burlete conductor y un traslape de ≥ 50 mm con
gap ≤ 1 mm (≈ 37–50 dB). Son resultados de un modelo: hay que medirlos (docs/RF-PROTOCOLO-MEDICION.md).

## 6. Límites

Incidencia normal, conductor perfecto (el plomo real añade < 0.1 dB a estas frecuencias), juntas largas (2D) salvo el
pasacables, polarización promediada y gap uniforme. El acoplamiento entre la junta y el cuarto es incoherente (sin
modos del cuarto). Error esperado de ±3–5 dB en la pérdida equivalente, más la incertidumbre del gap real, que domina:
medir el gap con galgas en 5 puntos por lado.

## 7. Costo de cómputo

| Dónde | Tabla completa (30 geometrías × 2 polarizaciones) |
|---|---|
| Este entorno (2 núcleos, numpy, 2 procesos) | 258 s de CPU en total; ≈ 15 Mceldas·paso/s por proceso |
| PC del propietario (23 núcleos) con `--parte k/23` | ≈ 15–30 s de reloj |
| GPU NVIDIA con CuPy (`--gpu`) | no conviene: los dominios son de 10–20 mil celdas y domina el arranque de cada paso |
| FDTD 3D de una puerta completa (1 × 2.1 m, celda de 1 mm) | `fdtd3d_abertura.py --estimar`: miles de millones de celdas; no hace falta, la 2D por metro de junta es la herramienta correcta |

## Cuarto completo (cola de cálculo)

La corrida de referencia del cuarto completo a 2.44 GHz con celdas de λ/10 en la GPU (C-01, autorizada el
29-11-2026) está en `fdtd3d_cuarto.py` y `correr_c01_cuarto_completo.ps1`; ver [COLA-CALCULO.md](COLA-CALCULO.md). La
onda completa sólo en juntas y puertas (este documento) sigue siendo la base del front.
