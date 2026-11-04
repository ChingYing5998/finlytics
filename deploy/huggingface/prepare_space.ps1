# Collects the files the Hugging Face Space needs into one folder
# (default: finlytics-space on your Desktop), ready to upload.
# Run from anywhere:  powershell -ExecutionPolicy Bypass -File deploy\huggingface\prepare_space.ps1

param([string]$Out = "$([Environment]::GetFolderPath('Desktop'))\finlytics-space")

$Repo = (Resolve-Path "$PSScriptRoot\..\..").Path

foreach ($needed in @("models", "results", "backend", "frontend")) {
    if (-not (Test-Path "$Repo\$needed")) { Write-Error "Missing folder: $Repo\$needed"; exit 1 }
}

if (Test-Path $Out) { Remove-Item $Out -Recurse -Force }
New-Item -ItemType Directory $Out | Out-Null

Copy-Item "$PSScriptRoot\Dockerfile", "$PSScriptRoot\README.md", "$PSScriptRoot\serve.py", "$PSScriptRoot\db_backup.py" $Out

# robocopy: /E = include subfolders, /XD and /XF = leave out
robocopy "$Repo\backend"  "$Out\backend"  /E /XD __pycache__ /XF .env *.pyc finance.db /NFL /NDL /NJH /NJS | Out-Null
robocopy "$Repo\frontend" "$Out\frontend" /E /XD node_modules dist /XF .env .env.local .env.production /NFL /NDL /NJH /NJS | Out-Null
robocopy "$Repo\models"   "$Out\models"   /E /NFL /NDL /NJH /NJS | Out-Null
robocopy "$Repo\results"  "$Out\results"  /E /NFL /NDL /NJH /NJS | Out-Null

$size = "{0:N0} MB" -f ((Get-ChildItem $Out -Recurse -File | Measure-Object Length -Sum).Sum / 1MB)
Write-Host "Ready: $Out ($size). Upload everything inside this folder to your Space."
