#!/bin/bash
# Starts the sample company and the built app: http://localhost:3400  (Ctrl+C or kill to stop)
export NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54399 NEXT_PUBLIC_SUPABASE_ANON_KEY=lab-anon-key SUPABASE_SERVICE_ROLE_KEY=lab-service NEXT_TELEMETRY_DISABLED=1
for p in $(powershell -c "(Get-NetTCPConnection -LocalPort 3400,54399 -State Listen -EA SilentlyContinue).OwningProcess | select -Unique" | tr -d '\r'); do powershell -c "if ((Get-Process -Id $p).ProcessName -eq 'node') { Stop-Process -Id $p -Force }"; done
node scripts/lab/server.mjs > "${TMPDIR:-/tmp}/lab.log" 2>&1 &
npx next start -p 3400 > "${TMPDIR:-/tmp}/app.log" 2>&1 &
for i in $(seq 60); do curl -s -m 2 localhost:54399/lab/people >/dev/null && curl -s -m 2 -o /dev/null localhost:3400/login && break; sleep .4; done; echo "ready"
