#!/bin/bash
# Runs one command with the app server up on port 8091, then always stops that server again.
cd "$(dirname "$0")/.."
../poster-app/.venv/Scripts/python.exe -m uvicorn main:app --app-dir server --host 127.0.0.1 --port 8091 > runs/server.log 2>&1 &
SP=$!
stop() {
  for P in $(powershell.exe -NoProfile -Command "Get-CimInstance Win32_Process -Filter \"Name='python.exe'\" | Where-Object { \$_.CommandLine -match 'uvicorn main:app --app-dir server --host 127.0.0.1 --port 8091' } | ForEach-Object { \$_.ProcessId }" | tr -d '\r'); do taskkill //PID $P //F > /dev/null 2>&1; done
  kill $SP 2> /dev/null
}
trap stop EXIT
for i in $(seq 1 40); do curl -s -o /dev/null http://127.0.0.1:8091/api/status && break; sleep 1; done
"$@"
grep -iE "error|traceback" runs/server.log | head -8
echo "server stopped after this run"
