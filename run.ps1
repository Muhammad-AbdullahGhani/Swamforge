# Starts Swarmforge on http://127.0.0.1:8091 . Stop it with Ctrl+C.
# Optional: set ANTHROPIC_API_KEY in this window first so the analyst can explain specialists in its own words.
$py = Join-Path $PSScriptRoot '..\poster-app\.venv\Scripts\python.exe'
if (-not (Test-Path $py)) { $py = 'python' }
Write-Host 'Swarmforge is starting on http://127.0.0.1:8091'
& $py -m uvicorn main:app --app-dir (Join-Path $PSScriptRoot 'server') --host 127.0.0.1 --port 8091
