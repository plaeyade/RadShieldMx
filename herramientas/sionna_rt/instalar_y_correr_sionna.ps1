# Sionna RT en la PC del propietario (Windows, NVIDIA RTX 5090 Laptop 24 GB): crea el entorno, instala Sionna, comprueba
# la GPU, corre la escena del cuarto y exporta la malla de niveles (CSV para el Mapa RF 3D) y la malla geométrica de la
# escena (escena.xml de Mitsuba + PLY por muro). Docs: docs/RF-SIONNA-RT.md.
# PowerShell 5.1. Sin comillas dobles dentro de los argumentos de los .exe; ${var} dentro de las cadenas.
# Uso (desde cualquier carpeta):
#   powershell -ExecutionPolicy Bypass -File C:\GAMMA\RadShieldMx\herramientas\sionna_rt\instalar_y_correr_sionna.ps1
#   ... -Escena C:\RadShield\escena_toluca.json -Difraccion
#   ... -SoloInstalar        (instala y prueba, sin correr la escena)
#   ... -Cpu                 (fuerza la variante LLVM en CPU)
param(
  [string]$Repo = (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)),
  [string]$Escena = '',
  [string]$Salida = (Join-Path $env:USERPROFILE 'Documents\RadShield\sionna'),
  [string]$Venv = '.venv-rf',
  [string]$Muestras = '1e7',
  [int]$Profundidad = 6,
  [switch]$Difraccion,
  [switch]$SoloInstalar,
  [switch]$SinPruebas,
  [switch]$Cpu
)
$ErrorActionPreference = 'Stop'
Set-Location $Repo
$script = 'herramientas\sionna_rt\escena_cuarto.py'
if (-not (Test-Path $script)) { throw "No encuentro ${script} en ${Repo}: pasa -Repo con la raíz de RadShieldMx." }
if (-not $Escena) { $Escena = 'herramientas\sionna_rt\ejemplo_cuarto_i131.json' }
if (-not (Test-Path $Escena)) { throw "No existe la escena ${Escena}" }

# 1) Python 3.12 (el lanzador py viene con el instalador oficial).
if (-not (Get-Command py -ErrorAction SilentlyContinue)) {
  Write-Host 'Instalando Python 3.12 con winget...'
  winget install --id Python.Python.3.12 -e --accept-source-agreements --accept-package-agreements
  $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
}

# 2) GPU y controlador: la RTX 5090 (Blackwell) necesita un controlador de la rama R570 o posterior.
$nvsmi = Get-Command nvidia-smi -ErrorAction SilentlyContinue
if ($nvsmi -and -not $Cpu) {
  $gpu = & nvidia-smi --query-gpu=name,driver_version,memory.total --format=csv,noheader | Select-Object -First 1
  Write-Host "GPU: ${gpu}"
  $ver = [double](($gpu -split ',')[1].Trim().Split('.')[0])
  if ($ver -lt 570) { Write-Warning "Controlador ${ver}: actualízalo (R570 o posterior) para Blackwell; si no, Sionna usará la CPU." }
} elseif (-not $Cpu) {
  Write-Warning 'No encuentro nvidia-smi: se usará la CPU (variante LLVM).'
}

# 3) Entorno virtual con Sionna RT (sionna-rt 2.2.0 trae mitsuba 3.9.1 y drjit 1.5.0, ruedas win_amd64).
$py = Join-Path $Venv 'Scripts\python.exe'
if (-not (Test-Path $py)) {
  Write-Host "Creando el entorno ${Venv}..."
  & py -3.12 -m venv $Venv
}
& $py -m pip install --upgrade pip
& $py -m pip install -r herramientas\sionna_rt\requirements.txt -r herramientas\rf_onda_completa\requirements.txt

# 4) Variante de Mitsuba: con GPU debe aparecer cuda_ad_mono_polarized.
& $py -c 'import mitsuba as mi; print(mi.variants())'
if ($Cpu) {
  $llvm = 'C:\Program Files\LLVM\bin\LLVM-C.dll'
  if (-not (Test-Path $llvm)) { winget install --id LLVM.LLVM -e --accept-source-agreements --accept-package-agreements }
  $env:DRJIT_LIBLLVM_PATH = $llvm
  $env:CUDA_VISIBLE_DEVICES = ''
}

# 5) Pruebas locales (sin GitHub Actions).
if (-not $SinPruebas) { & $py -m pytest -q herramientas\sionna_rt\pruebas }
if ($SoloInstalar) { Write-Host 'Sionna RT instalado.'; return }

# 6) Escena del cuarto: malla de niveles (CSV) y malla geométrica (XML + PLY).
New-Item -ItemType Directory -Force $Salida | Out-Null
$nombre = [IO.Path]::GetFileNameWithoutExtension($Escena)
$csv = Join-Path $Salida ($nombre + '_malla.csv')
$geom = Join-Path $Salida ($nombre + '_escena')
$argumentos = @($script, $Escena, '--salida', $csv, '--muestras', $Muestras, '--profundidad', $Profundidad, '--exportar-escena', $geom)
if ($Difraccion) { $argumentos += '--difraccion' }
$inicio = Get-Date
& $py @argumentos
$min = [math]::Round(((Get-Date) - $inicio).TotalMinutes, 1)
Write-Host "Listo en ${min} min."
Write-Host "Malla de niveles: ${csv} (Mapa RF 3D > Trazado de rayos (Sionna RT) > Malla externa (CSV))."
Write-Host "Malla geométrica: ${geom} (escena.xml + PLY por servicio; se abre en Blender o MeshLab)."
