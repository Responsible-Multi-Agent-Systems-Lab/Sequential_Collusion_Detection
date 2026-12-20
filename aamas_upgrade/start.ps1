# Start the app from any folder: backend plus built frontend on http://localhost:8000/
#   powershell -ExecutionPolicy Bypass -File "<repo folder>\aamas_upgrade\start.ps1"
$root = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $root
Write-Host "Starting from $root ; open http://localhost:8000/ when you see 'Uvicorn running' (about 15 seconds). Ctrl+C stops it."
python -m uvicorn aamas_upgrade.backend.app:app --port 8000
