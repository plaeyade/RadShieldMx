# Sionna RT: trazado de rayos del cuarto y comparación con el modelo multi-pared

Bandera **`VITE_RF_SIONNA_MEDICIONES`, apagada por omisión** (también en `.env.staging`). Requiere `VITE_MAPA_RF_3D`.
El script corre fuera del navegador (Python, en la PC); el diálogo sólo exporta la escena e importa la malla.

## 1. Qué es y qué versión

- **Sionna RT** (NVIDIA): trazado de rayos diferenciable para propagación de radio, sobre Mitsuba 3 y Dr.Jit. Calcula
  reflexión especular y difusa, transmisión (refracción) a través de muros, y difracción en cuñas y aristas con UTD.
  Usa los materiales de ITU-R P.2040. Referencias: Hoydis et al., arXiv:2303.11103 (2023); *Sionna RT: Technical
  Report*, arXiv:2504.21719 (2025).
- **Versión verificada el 29-11-2026:** `sionna-rt` 2.2.0 (PyPI, 29-09-2026), con `mitsuba` 3.9.1 y `drjit` 1.5.0.
  Python ≥ 3.10.
- **Licencia:** Apache-2.0 (Sionna, Mitsuba 3 y Dr.Jit son de código abierto: BSD/Apache). Se puede usar y
  redistribuir; el repo sólo trae nuestro script, no el paquete.
- **Requisitos:**
  - GPU NVIDIA: la variante `cuda_ad_mono_polarized` sólo pide el **controlador** NVIDIA (incluye OptiX); no hace falta
    el CUDA Toolkit.
  - Sin GPU: la variante `llvm_ad_mono_polarized` corre en CPU y necesita la biblioteca de LLVM. En Linux suele estar
    instalada. En Windows hay que instalar LLVM y, si Dr.Jit no la encuentra, apuntar `DRJIT_LIBLLVM_PATH` a
    `LLVM-C.dll`.
  - Sionna elige la variante sola: `cuda` si hay GPU, `llvm` si no.
- **¿Windows o WSL?** Las dos. Mitsuba 3.9.1 y Dr.Jit 1.5.0 publican ruedas `win_amd64` (Python 3.10–3.14), así que
  corre nativo en Windows. WSL2 con Ubuntu 24.04 (la plataforma que recomienda NVIDIA) también sirve, con la GPU por
  el controlador de Windows.
- **Probado aquí** en Linux, CPU (variante `llvm`, 2 núcleos): el cuarto de ejemplo, 6 servicios × 6 alturas
  (6 480 celdas por servicio), 4·10⁶ rayos y 5 rebotes tardan 15 s; con difracción en cuñas, 48 s.

## 2. Flujo

1. Mapa RF 3D → panel «Trazado de rayos (Sionna RT)» → **Exportar escena para Sionna (JSON)**. El archivo trae:
   - los muros en metros con sus capas;
   - plafón y losas;
   - la huella;
   - un emisor por capa activa (interior: posición y PIRE; exterior: azimut, elevación y nivel en fachada) y su
     pérdida por cuerpo;
   - la **misma malla** que el modelo (origen, celda y alturas);
   - las juntas, si está encendida `VITE_RF_JUNTAS_FDTD`.
2. En la PC: `escena_cuarto.py escena.json --salida malla.csv`. La salida es un CSV
   `x_m,y_m,z_m,nivel_dBm,servicio,fuente`.
3. En el panel: **Malla externa (CSV)**. El diálogo compara con la capa visible: sesgo, RMSE, MAE, percentil 90 de
   |Δ| y acuerdo de la clase de cobertura (buena / marginal / sin servicio). Sirve también para otra herramienta que
   exporte esas columnas, como Wireless InSite, openEMS o un escaneo.

Cómo arma la escena el script:

- **Muros:** cada muro es un plano en su eje, no una caja. Sionna trata cada superficie como una lámina del espesor
  del material, así que una caja contaría el muro dos veces.
- **Material por muro:** si el muro tiene una capa conductora, manda el conductor. Si no, se usa el dieléctrico más
  grueso con el espesor total. η' y σ salen de ITU-R P.2040-3 a la frecuencia de cada capa, igual que en el front;
  bajo 1 GHz es una extrapolación, igual que en el front.
- **Celdas sin rayos:** se marcan con −200 dBm. Así queda el interior del cuarto plomado sin juntas: el plomo no deja
  pasar nada; lo que entra lo agrega `fugaJuntas.ts`.
- **Difracción:** con `--difraccion` se calcula en las esquinas entre muros (cuñas). Las aristas libres sólo se
  incluyen con `--aristas-libres`, para mamparas, porque el borde superior de un muro real toca la losa.

## 3. Resultado en el cuarto de ejemplo (sintético; AP de Wi-Fi a 1 m del muro sur, en el pasillo)

| Región | Sionna − multi-pared (Wi-Fi 2.4/5 GHz, BLE, WMTS) | Lectura |
|---|---|---|
| Pasillo, con vista directa al AP | sesgo +1.4 dB, RMSE 1.7 dB, misma clase en el 100 % | coinciden; la reflexión en el muro plomado suma ~1.4 dB |
| Detrás del edificio (sombra) | multi-pared mucho más pesimista (RMSE 46 dB sin difracción, 71 dB con ella) | el multi-pared atraviesa dos muros plomados; Sionna rodea por reflexión y difracción. En un hospital real los demás muros cambian esto: hay que modelarlos |
| Dentro del cuarto plomado | Sionna: ningún rayo (−200 dBm) | la RF que entra es la de las juntas: ver docs/RF-ONDA-COMPLETA-JUNTAS.md |
| LTE 700 / 5G 3.5 GHz exterior (azimut 45°) | sesgo +1.7 dB, RMSE 12 dB en el pasillo | la parte del pasillo a la sombra del cuarto no recibe rayos directos |

Conclusión: el multi-pared es bueno con vista directa o a través de uno o dos muros dieléctricos. Se equivoca de
decenas de dB en sombras y en cuartos metálicos. Ahí mandan **Sionna, que da las reflexiones y la difracción, y la
tabla FDTD, que da las juntas**. La medición en sitio decide entre los dos.

## 4. Instalación y uso en la PC (PowerShell 5.1)

Las órdenes no llevan comillas dobles dentro de los argumentos de los `.exe`. Las variables dentro de cadenas van
como `${var}`.

```powershell
# 1) Python 3.12 (si no está) y carpeta del repo
winget install --id Python.Python.3.12 -e
$repo = 'C:\GAMMA\RadShieldMx'
Set-Location $repo

# 2) Entorno virtual con Sionna RT
py -3.12 -m venv .venv-rf
.\.venv-rf\Scripts\Activate.ps1
python -m pip install --upgrade pip
python -m pip install -r herramientas\sionna_rt\requirements.txt -r herramientas\rf_onda_completa\requirements.txt

# 3) Comprobar la variante (con GPU NVIDIA debe aparecer cuda_ad_mono_polarized)
python -c 'import mitsuba as mi; print(mi.variants())'

# 3b) Sólo si no hay GPU o la variante cuda falla: LLVM para la CPU
winget install --id LLVM.LLVM -e
$env:DRJIT_LIBLLVM_PATH = 'C:\Program Files\LLVM\bin\LLVM-C.dll'

# 4) Pruebas locales (sin GitHub Actions)
python -m pytest -q herramientas\sionna_rt\pruebas herramientas\rf_onda_completa\pruebas

# 5) Cuarto de ejemplo, o la escena exportada desde el diálogo
$salida = Join-Path $env:USERPROFILE 'Documents\sionna_cuarto_i131.csv'
python herramientas\sionna_rt\escena_cuarto.py herramientas\sionna_rt\ejemplo_cuarto_i131.json --salida $salida --muestras 1e7 --profundidad 6 --difraccion
Write-Host "Malla lista en ${salida}: impórtala en el panel Sionna del Mapa RF 3D"
```

Tiempos esperados en la PC (23 núcleos y GPU NVIDIA):

| Corrida | Tiempo |
|---|---|
| Variante `cuda`, cuarto de ejemplo con 10⁷ rayos, 6 rebotes y difracción | segundos por servicio |
| CPU de 23 núcleos | ≈ 1 min en total |
| Un piso completo del hospital (≈ 50 × 30 m, celda 0.25 m) | minutos en GPU |

### 4.1 Revisión del 29-11-2026 y script de un paso (PC del Dr.: Windows, RTX 5090 Laptop de 24 GB)

Revisión de las instrucciones anteriores:

- **Siguen vigentes.** `sionna-rt` 2.2.0 trae ruedas `win_amd64` de Mitsuba 3.9.1 y Dr.Jit 1.5.0. No hace falta el CUDA
  Toolkit.
- **RTX 5090 (Blackwell):** necesita un controlador NVIDIA de la rama **R570 o posterior**. El script lo comprueba con
  `nvidia-smi` y avisa si es más viejo; con un controlador viejo, Sionna cae a la CPU.
- **24 GB de VRAM sobran** para el cuarto (MB) y para un piso completo (cientos de MB con 10⁷ rayos).
- Faltaba exportar la **malla geométrica** de la escena. `escena_cuarto.py` ahora acepta `--exportar-escena CARPETA`, que
  guarda `escena.xml` de Mitsuba y un PLY por muro y losa, con sus radio-materiales, en una carpeta por servicio. También
  acepta `--solo-exportar`, que no necesita Sionna ni GPU y tiene su prueba.

El script `herramientas\sionna_rt\instalar_y_correr_sionna.ps1` hace, en orden:

1. Instala Python 3.12 con winget si no está.
2. Comprueba la GPU y el controlador.
3. Crea `.venv-rf` e instala Sionna y las dependencias.
4. Muestra las variantes de Mitsuba: debe aparecer `cuda_ad_mono_polarized`.
5. Corre las pruebas locales.
6. Corre la escena del cuarto.

Exporta:

- la **malla de niveles** (`*_malla.csv`), para «Malla externa (CSV)» del panel;
- la **malla geométrica** (`*_escena\<servicio>\escena.xml` + PLY).

**Comando exacto** (PowerShell 5.1, con el repositorio en `C:\GAMMA\RadShieldMx`):

```powershell
powershell -ExecutionPolicy Bypass -File C:\GAMMA\RadShieldMx\herramientas\sionna_rt\instalar_y_correr_sionna.ps1
```

Variantes:

```powershell
# con difracción en cuñas
powershell -ExecutionPolicy Bypass -File C:\GAMMA\RadShieldMx\herramientas\sionna_rt\instalar_y_correr_sionna.ps1 -Difraccion
# con la escena exportada del diálogo
powershell -ExecutionPolicy Bypass -File C:\GAMMA\RadShieldMx\herramientas\sionna_rt\instalar_y_correr_sionna.ps1 -Escena C:\RadShield\escena_toluca.json
# sólo instalar y probar
powershell -ExecutionPolicy Bypass -File C:\GAMMA\RadShieldMx\herramientas\sionna_rt\instalar_y_correr_sionna.ps1 -SoloInstalar
```

Los resultados quedan en `Documents\RadShield\sionna\` (`-Salida` lo cambia).

## 5. Pendiente

- Escena real: muros del plano de cada sitio, o del IFC o el escaneo cuando lleguen.
- Calibración diferenciable de los materiales contra las mediciones del protocolo (Sionna optimiza ε y σ por gradiente).
- Varios pisos.
