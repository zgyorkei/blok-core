# Derives one flat's floor plan from an architect's PDF floor plan sheet.
#
#   .\run.ps1 -Pdf 'C:\drawings\floor-plan.pdf' -Flat A101
#
# Writes <Out>\<Flat>-plan.json: a FloorPlanModel the app stores in a project.
# Everything else it writes (a dump of the sheet's text and drawing, a preview)
# stays in <Out>, outside the repository: the drawing dump alone is tens of MB.
#
# The Python environment is made in <Machine>\floorplan-tools, the app's
# per-machine folder (%LOCALAPPDATA%\<its data folder>), where the app looks
# for it when it runs the tool from its sources. An app's own steps
# (FLOORPLAN_STEPS, see runner.py) are not needed for a flat's plan.
param(
  [Parameter(Mandatory)] [string]$Pdf,
  [Parameter(Mandatory)] [string]$Flat,
  [string]$Out = (Join-Path $env:TEMP 'floorplan-from-pdf'),
  [string]$Sheet = '',
  [string]$Machine = (Join-Path $env:LOCALAPPDATA 'blok-core')
)
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
New-Item -ItemType Directory -Force $Out | Out-Null
if (-not $Sheet) { $Sheet = ([IO.Path]::GetFileNameWithoutExtension($Pdf) -split '_')[0] }

# An environment of its own, so nothing is installed into the system Python.
$venv = Join-Path $Machine 'floorplan-tools'
$python = Join-Path $venv 'Scripts\python.exe'
if (-not (Test-Path $python)) {
  python -m venv $venv
  & $python -m pip install --disable-pip-version-check -q -r (Join-Path $here 'requirements.txt')
  # RapidOCR brings the full OpenCV along, into the same cv2 folder as the
  # headless one: only the headless one stays.
  & $python -m pip uninstall --disable-pip-version-check -q -y opencv-python
  $headless = (Select-String -Path (Join-Path $here 'requirements.txt') -Pattern '^opencv-python-headless==\S+').Matches[0].Value
  & $python -m pip install --disable-pip-version-check -q --force-reinstall --no-deps $headless
}
$py = @('-I', '-X', 'utf8')

& $python @py (Join-Path $here 'survey.py') $Pdf $Out
& $python @py (Join-Path $here 'derive.py') $Out $Flat 150
& $python @py (Join-Path $here 'build_plan.py') $Out $Flat $Sheet

Write-Host "plan: $(Join-Path $Out "$Flat-plan.json")"
