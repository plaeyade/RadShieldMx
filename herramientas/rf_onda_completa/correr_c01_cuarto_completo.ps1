# Cola de cálculo RadShield-MX, corrida C-01: FDTD 3D de cuarto completo a 2.44 GHz, celda λ/10, en la GPU NVIDIA.
# PowerShell 5.1. Sin comillas dobles dentro de los argumentos de los .exe; ${var}: dentro de las cadenas.
# Uso (desde la raíz del repositorio):
#   powershell -ExecutionPolicy Bypass -File herramientas\rf_onda_completa\correr_c01_cuarto_completo.ps1
#   powershell -ExecutionPolicy Bypass -File herramientas\rf_onda_completa\correr_c01_cuarto_completo.ps1 -Escena C:\ruta\escena_sitio.json
param(
  [string]$Escena = 'herramientas\sionna_rt\ejemplo_cuarto_i131.json',
  [string]$Salida = 'salidas\fdtd_c01',
  [string]$Venv = '.venv-fdtd',
  [switch]$SoloEstimar,
  [switch]$SinPasillo
)
$ErrorActionPreference = 'Stop'
$script = 'herramientas\rf_onda_completa\fdtd3d_cuarto.py'
if (-not (Test-Path $script)) { throw 'Ejecuta el script desde la raíz de RadShieldMx.' }
if (-not (Test-Path $Escena)) { throw "No existe la escena ${Escena}" }

# 1) Entorno: Python 3.12 + numpy + CuPy (rueda de CUDA 12; sólo pide el controlador NVIDIA).
if (-not (Test-Path (Join-Path $Venv 'Scripts\python.exe'))) {
  Write-Host "Creando el entorno ${Venv}..."
  & py -3.12 -m venv $Venv
  & (Join-Path $Venv 'Scripts\python.exe') -m pip install --upgrade pip
  & (Join-Path $Venv 'Scripts\python.exe') -m pip install -r herramientas\rf_onda_completa\requirements.txt cupy-cuda12x
}
$py = Join-Path $Venv 'Scripts\python.exe'
# Comprobación de la GPU: número de GPU y memoria total en GB.
& $py -c 'import cupy; print(cupy.cuda.runtime.getDeviceCount(), cupy.cuda.Device(0).mem_info[1] // 2**30)'

New-Item -ItemType Directory -Force $Salida | Out-Null
$inicio = Get-Date

# En PowerShell 5.1, con ErrorActionPreference = 'Stop', cualquier línea que Python escriba en stderr y pase por 2>&1
# detiene el guion (p. ej. el aviso de CuPy «CUDA path could not be detected», 01-12-2026). Desde aquí los errores se
# deciden por el código de salida de Python.
$ErrorActionPreference = 'Continue'
function Comprobar([string]$paso) {
  if ($LASTEXITCODE -ne 0) { Write-Host "FALLO en ${paso} (código ${LASTEXITCODE}); revisa el .log en ${Salida}"; exit $LASTEXITCODE }
}

# 2) Estimación (celdas, memoria, tiempo).
& $py $script $Escena --estimar
& $py $script $Escena --estimar --modo pasillo --servicio wifi24
if ($SoloEstimar) { return }

# 3) C-01a: gateway/AP DENTRO del cuarto (BLE 2.44 GHz, 0 dBm), juntas cerradas. Resultado directo.
& $py $script $Escena --gpu --servicio ble --pire 0 --salida (Join-Path $Salida 'c01a_interior_ble') 2>&1 | Tee-Object -FilePath (Join-Path $Salida 'c01a.log')
Comprobar 'C-01A'

# 4) C-01b: AP del pasillo (Wi-Fi 2.4 GHz de la escena), juntas ensanchadas a una celda: COTA SUPERIOR de lo que entra.
if (-not $SinPasillo) {
  & $py $script $Escena --gpu --modo pasillo --servicio wifi24 --salida (Join-Path $Salida 'c01b_pasillo_wifi24') 2>&1 | Tee-Object -FilePath (Join-Path $Salida 'c01b.log')
  Comprobar 'C-01B'
}

$min = [math]::Round(((Get-Date) - $inicio).TotalMinutes, 1)
Write-Host "Listo en ${min} min. Resultados en ${Salida}: CSV para el diálogo, _fino.npz y _resumen.json."
Write-Host 'Importa el CSV en Mapa RF 3D > Comparar con malla externa (bandera VITE_RF_SIONNA_MEDICIONES).'
