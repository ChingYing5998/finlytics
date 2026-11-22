# Collects the files the Hugging Face Space needs into one folder
# (default: finlytics-space on your Desktop), ready to upload, and
# builds the website for it (the Space has no Node.js).
# Run from your FYP folder:
#   powershell -ExecutionPolicy Bypass -File deploy\huggingface\prepare_space.ps1

param([string]$Out = "$([Environment]::GetFolderPath('Desktop'))\finlytics-space")

$Repo = (Resolve-Path "$PSScriptRoot\..\..").Path

foreach ($needed in @("models", "results", "backend", "frontend")) {
    if (-not (Test-Path "$Repo\$needed")) { Write-Error "Missing folder: $Repo\$needed"; exit 1 }
}

if (Test-Path $Out) { Remove-Item $Out -Recurse -Force }
New-Item -ItemType Directory $Out | Out-Null

foreach ($file in @("README.md", "start.py", "requirements.txt", "serve.py", "db_backup.py")) {
    Copy-Item "$PSScriptRoot\$file" $Out
}

# robocopy: /E = include subfolders, /XD and /XF = leave out
robocopy "$Repo\backend" "$Out\backend" /E /XD __pycache__ /XF .env *.pyc finance.db /NFL /NDL /NJH /NJS | Out-Null
# Only the files the web app loads (models\deployment); older notebook
# runs saved them straight into models
if (Test-Path "$Repo\models\deployment") {
    robocopy "$Repo\models\deployment" "$Out\models\deployment" /E /NFL /NDL /NJH /NJS | Out-Null
} else {
    robocopy "$Repo\models" "$Out\models" /E /NFL /NDL /NJH /NJS | Out-Null
}
robocopy "$Repo\results" "$Out\results" /E /NFL /NDL /NJH /NJS | Out-Null

# Website: built here with the backend at /api (same link). The Google
# client ID comes from frontend\.env.local, as for local development.
Write-Host "Building the website..."
$env:VITE_API_URL = "/api"
Push-Location "$Repo\frontend"
npm run build -- --outDir "$Out\frontend\dist" --emptyOutDir
$buildExit = $LASTEXITCODE
Pop-Location
Remove-Item Env:VITE_API_URL

if ($buildExit -ne 0) { Write-Error "The website build failed - see the messages above."; exit 1 }

$size = "{0:N0} MB" -f ((Get-ChildItem $Out -Recurse -File | Measure-Object Length -Sum).Sum / 1MB)
Write-Host "Ready: $Out ($size). Upload everything inside this folder to your Space."
