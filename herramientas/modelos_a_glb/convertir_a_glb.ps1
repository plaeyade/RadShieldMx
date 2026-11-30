# Camino OFICIAL para el modo «Real» del búnker: convertir IFC / STEP / OBJ / STL / PLY / FBX a GLB FUERA DE LÍNEA, en la
# PC, para no abrir la CSP del navegador ('unsafe-eval' que pedirían web-ifc y occt-import-js). Docs: docs/IFC-A-GLB.md.
# PowerShell 5.1. Sin comillas dobles dentro de los argumentos de los .exe; ${var} dentro de las cadenas.
# Uso:
#   powershell -ExecutionPolicy Bypass -File herramientas\modelos_a_glb\convertir_a_glb.ps1 -Entrada C:\RadShield\cuarto.ifc
#   ... -Entrada C:\RadShield\kiube.step -Salida C:\RadShield\kiube.glb -Escala 0.001
#   ... -Entrada C:\RadShield\escaneo.obj -Diezmar 0.5
# Métodos: ifcconvert (IFC; IfcOpenShell), freecad (STEP/IFC -> OBJ) + blender (OBJ -> GLB), blender (OBJ/STL/PLY/FBX/glTF,
# e IFC con el complemento Bonsai). -Metodo auto elige según la extensión.
param(
  [Parameter(Mandatory = $true)][string]$Entrada,
  [string]$Salida = '',
  [ValidateSet('auto', 'ifcconvert', 'freecad', 'blender')][string]$Metodo = 'auto',
  [string]$IfcConvert = '',
  [string]$Blender = '',
  [string]$FreeCAD = '',
  [double]$Escala = 1.0,
  [double]$Diezmar = 1.0,
  [double]$Deflexion = 2.0
)
$ErrorActionPreference = 'Stop'
$aqui = $PSScriptRoot
if (-not (Test-Path $Entrada)) { throw "No existe ${Entrada}" }
$Entrada = (Resolve-Path $Entrada).Path
$ext = [IO.Path]::GetExtension($Entrada).ToLower()
if (-not $Salida) { $Salida = [IO.Path]::ChangeExtension($Entrada, '.glb') }

function Buscar([string]$dado, [string]$nombre, [string[]]$raices) {
  if ($dado -and (Test-Path $dado)) { return $dado }
  $c = Get-Command $nombre -ErrorAction SilentlyContinue
  if ($c) { return $c.Source }
  foreach ($r in $raices) {
    if (Test-Path $r) {
      $h = Get-ChildItem $r -Recurse -Filter $nombre -ErrorAction SilentlyContinue | Sort-Object FullName -Descending | Select-Object -First 1
      if ($h) { return $h.FullName }
    }
  }
  return $null
}
$pf = $env:ProgramFiles
function ExeBlender { Buscar $Blender 'blender.exe' @((Join-Path $pf 'Blender Foundation')) }
function ExeFreeCAD { Buscar $FreeCAD 'FreeCADCmd.exe' @((Join-Path $pf 'FreeCAD 1.0'), (Join-Path $pf 'FreeCAD 0.21'), $pf) }
function ExeIfc { Buscar $IfcConvert 'IfcConvert.exe' @('C:\IfcOpenShell', (Join-Path $pf 'IfcOpenShell')) }

if ($Metodo -eq 'auto') {
  if ($ext -eq '.ifc') { if (ExeIfc) { $Metodo = 'ifcconvert' } else { $Metodo = 'blender' } }
  elseif ($ext -eq '.step' -or $ext -eq '.stp') { $Metodo = 'freecad' }
  else { $Metodo = 'blender' }
}
Write-Host "Convirtiendo ${Entrada} -> ${Salida} con ${Metodo}"

function Blender-A-Glb([string]$desde) {
  $exe = ExeBlender
  if (-not $exe) { throw 'No encuentro blender.exe: instálalo (winget install --id BlenderFoundation.Blender -e) o pasa -Blender.' }
  $env:RS_ENTRADA = $desde
  $env:RS_SALIDA = $Salida
  $env:RS_ESCALA = [string]$Escala
  $env:RS_DIEZMAR = [string]$Diezmar
  & $exe --background --factory-startup --python (Join-Path $aqui 'a_glb_blender.py')
  if ($LASTEXITCODE -ne 0) { throw "Blender terminó con código ${LASTEXITCODE}" }
}

switch ($Metodo) {
  'ifcconvert' {
    $exe = ExeIfc
    if (-not $exe) { throw 'No encuentro IfcConvert.exe (IfcOpenShell): descárgalo de ifcopenshell.org y pasa -IfcConvert.' }
    if (Test-Path $Salida) { Remove-Item $Salida }
    & $exe $Entrada $Salida
    if ($LASTEXITCODE -ne 0) { throw "IfcConvert terminó con código ${LASTEXITCODE}" }
    if ($Escala -ne 1.0 -or $Diezmar -lt 1.0) { Blender-A-Glb $Salida }
  }
  'freecad' {
    $exe = ExeFreeCAD
    if (-not $exe) { throw 'No encuentro FreeCADCmd.exe: instala FreeCAD 1.0 (winget install --id FreeCAD.FreeCAD -e) o pasa -FreeCAD.' }
    $obj = [IO.Path]::ChangeExtension($Salida, '.obj')
    # FreeCADCmd abre como documento cualquier argumento extra: los datos van por variables de entorno.
    $env:RS_ENTRADA = $Entrada
    $env:RS_SALIDA = $obj
    $env:RS_DEFLEXION = [string]$Deflexion
    & $exe (Join-Path $aqui 'a_obj_freecad.py')
    if (-not (Test-Path $obj)) { throw 'FreeCAD no generó el OBJ: revisa el mensaje anterior.' }
    Blender-A-Glb $obj
  }
  'blender' { Blender-A-Glb $Entrada }
}
$kb = [math]::Round((Get-Item $Salida).Length / 1KB)
Write-Host "Listo: ${Salida} (${kb} KB). Impórtalo en Mapa RF 3D > Búnker > Real (no se versiona en git si es de un sitio real)."
