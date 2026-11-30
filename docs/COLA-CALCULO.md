# Cola de cálculo pesado (RF de onda completa y trazado de rayos)

Corridas que no caben en el navegador ni en las pruebas automáticas y se hacen **una vez** en la PC del propietario
(23 núcleos, GPU NVIDIA). Cada una deja un CSV que el Mapa RF 3D importa en «Comparar con malla externa»
(`VITE_RF_SIONNA_MEDICIONES`) y un resumen JSON. Base de onda completa vigente: **sólo juntas y puertas**
(`fdtd_juntas.py`, tabla `src/data/rf/fugaJuntasFDTD.json`); estas corridas son de referencia y comprobación.

| Id | Corrida | Estado | Celdas / memoria | Tiempo estimado | Autorizada |
|---|---|---|---|---|---|
| C-00 | Tabla de juntas 2D (30 geometrías × 2 polarizaciones) | **hecha** (#89) | 10–20 mil por caso | 15–30 s en la PC | sí |
| C-01a | **Cuarto completo 3D, 2.44 GHz, λ/10, gateway BLE / AP dentro del cuarto**, juntas cerradas | **en cola: después de medir** (decisión del Dr., 29-11-2026; ≈ 07–11-12, tras la medición de Toluca del 03–04-12) | 58 M celdas de 12.3 mm, ≈ 3.4 GB | ≈ 5–10 min GPU (tope ≈ 15 min); ≈ 4–8 h CPU | **sí (29-11-2026)** |
| C-01b | Igual, AP del pasillo (Wi-Fi 2.4 GHz) con las juntas **ensanchadas a una celda** (cota superior) | en cola, opcional, después de medir | 68 M celdas, ≈ 4.0 GB | ≈ 6–12 min GPU | sí (va con C-01) |
| C-02 | Sionna RT de la escena real del sitio | pendiente de instalar Sionna en la PC | — | segundos en GPU | sí (#89) |
| C-03 | Cuarto completo 3D a **5 GHz, λ/10** | **opción futura** (registrada el 29-11-2026): sólo si C-01 y la medición fallan el criterio (§3) | 435 M celdas, ≈ 25 GB | ≈ 1–2 h en una GPU de ≥ 32 GB | decide el Dr. |
| C-04 | Cuarto completo 3D a **5 GHz, λ/20** | **no recomendada** (§3) | 3 260 M celdas, ≈ 190 GB | no cabe en ninguna GPU de PC | decide el Dr. |
| C-05 | **IFC / STEP → GLB fuera de línea** (camino oficial del modo «Real»; la CSP no se abre) | **listo para usar**: `herramientas\modelos_a_glb\convertir_a_glb.ps1` | — | segundos a minutos en CPU | sí (29-11-2026); ver [IFC-A-GLB.md](IFC-A-GLB.md) |

Las cifras de celdas y memoria salen de `fdtd3d_cuarto.py --estimar` con la escena de ejemplo (cuarto de 4 × 4.5 × 3 m
más 0.3 m de margen, losas y capa absorbente de 16 celdas). El tiempo de GPU supone ≈ 2 000 M celdas·paso/s con CuPy
(supuesto conservador para una NVIDIA de escritorio); el de CPU se midió aquí: ≈ 22–35 M celdas·paso/s con numpy.
El número de pasos depende de cuánto tarda en apagarse el cuarto: con plomo detrás del concreto el cuarto es
reverberante. En una corrida de prueba del cuarto de ejemplo a 0.9 GHz la energía bajó ≈ 2.7 veces cada 1 000 pasos
(63 ns); por eso el tiempo se da como intervalo y el script para solo con el criterio de energía (`--tol 1e-5`).

## 1. C-01: qué es y cómo se corre

`herramientas/rf_onda_completa/fdtd3d_cuarto.py` (propio, numpy/CuPy, sin GPL):

- Yee 3D en float32; concreto con ε' y σ de ITU-R P.2040-3 a la frecuencia; plomo y acero como conductor perfecto;
  capa absorbente graduada en los 6 lados.
- Fuente: dipolo vertical con pulso gaussiano modulado a 2.44 GHz; DFT en planos horizontales (las alturas de la
  malla de la escena).
- **Normalización validada** contra Friis en espacio libre: diferencia ≤ 0.1 dB a 0.3–0.5 m
  (`pruebas/test_fdtd3d_cuarto.py`).
- Salida: `*.csv` (promedio de potencia en celdas de 0.25 m, la misma malla que el multi-pared y Sionna), `*_fino.npz`
  (campo fino para el *fading*) y `*_resumen.json` (mediana, p10, p90, σ del *fading*).
- Límite físico: a λ/10 (12.3 mm) una rendija de 3 mm no se puede dibujar. Por eso C-01a deja las juntas cerradas (su
  fuga ya la da C-00) y C-01b las ensancha a una celda y se etiqueta **cota superior**. El maniquí de tejido es
  opcional (`--paciente x,y`): a λ/10 el tejido queda sub-resuelto.

**Comando (PowerShell 5.1, desde la raíz del repositorio):**

```powershell
powershell -ExecutionPolicy Bypass -File herramientas\rf_onda_completa\correr_c01_cuarto_completo.ps1
# sólo la estimación:
powershell -ExecutionPolicy Bypass -File herramientas\rf_onda_completa\correr_c01_cuarto_completo.ps1 -SoloEstimar
# con la escena real exportada del diálogo:
powershell -ExecutionPolicy Bypass -File herramientas\rf_onda_completa\correr_c01_cuarto_completo.ps1 -Escena C:\RadShield\escena_toluca.json
```

El script crea `.venv-fdtd` con `py -3.12`, instala numpy y `cupy-cuda12x` (sólo pide el controlador NVIDIA), estima,
corre C-01a y C-01b y deja los resultados en `salidas\fdtd_c01\`. No lleva comillas dobles dentro de los argumentos de
los `.exe` y usa `${var}:` dentro de las cadenas.

**Criterio de lectura** (opinión de expertos): si la mediana local de C-01a en la malla de 0.25 m difiere del
multi-pared y de Sionna en |sesgo| ≤ 3 dB y RMSE ≤ 6 dB dentro del cuarto, los modelos rápidos bastan y no hace falta
nada más pesado. El σ del *fading* fino (≈ 5.6 dB si es Rayleigh) indica el margen que hay que sumar al umbral del
gateway si el receptor no se mueve.

## 2. ¿Por qué 2.44 GHz a λ/10 y no otra?

- 2.44 GHz cubre BLE y Wi-Fi 2.4, los dos servicios que deciden dónde va el gateway del cuarto.
- λ/10 es el mínimo práctico (≈ 1–2 % de error de fase por longitud de onda). Dentro del concreto (n ≈ 2.3) quedan
  ≈ 4.4 celdas por longitud de onda: suficiente para su atenuación y reflexión, no para el detalle de fase dentro del
  muro, que no se usa.
- Cabe en cualquier GPU de ≥ 6 GB.

## 3. ¿5 GHz a λ/20 es indispensable o agrega algo real? (recomendación; el Dr. decide)

**No es indispensable y casi no agrega nada útil.** Razones:

1. **No cabe:** con la escena de ejemplo son ≈ 3 260 M celdas y ≈ 190 GB (el informe anterior daba 2 200 M y 89 GB
   con otro dominio y otra cuenta de bytes; el orden es el mismo). No cabe en ninguna GPU de escritorio ni en la RAM de
   la PC; habría que rentar un nodo de varias GPU de centro de datos y reescribir el solver por dominios.
2. **Lo que resolvería ya no importa:** el detalle extra es el patrón de interferencia a escala de centímetros
   (λ = 6 cm a 5 GHz). Un teléfono, una bomba o un wearable se mueven más que eso y ese *fading* se promedia; la
   incertidumbre de las entradas (gap real de la puerta, ε del concreto, muebles, personas) es de 6–10 dB, mucho más que
   la diferencia entre λ/10 y λ/20 (fracciones de dB en la mediana local).
3. **Lo que sí importa a 5 GHz ya está cubierto:** la fuga por juntas a 5 GHz está en la tabla de onda completa con
   celdas de 0.1–1 mm (C-00), y las reflexiones y sombras a 5 GHz las da Sionna (C-02) en segundos.

**Recomendación:**

- **Primero medir** en Toluca (03–04-12) y **después** correr **C-01** (autorizada), para compararlos el mismo día.
- Si C-01 y la medición coinciden con los modelos rápidos (criterio de §1), **no correr nada a 5 GHz**.
- Si C-01 falla el criterio, el siguiente paso sería **C-03 (5 GHz a λ/10)**, no λ/20: 435 M celdas y ≈ 25 GB, que
  caben en una GPU de 32–48 GB (o una GPU rentada por horas).
- **C-04 (5 GHz a λ/20): no recomendada.**

Nivel: opinión de expertos / cálculo propio (Taflove y Hagness, *Computational Electrodynamics: The FDTD Method*, 3.ª
ed., cap. 4, para la dispersión numérica en función de las celdas por longitud de onda).
