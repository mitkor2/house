#!/usr/bin/env bash
# Runs on every start of the test copy.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .data
setsid nohup npm run worker > .data/worker.log 2>&1 < /dev/null &
setsid nohup npx next start -p 3000 > .data/web.log 2>&1 < /dev/null &
for _ in $(seq 60); do curl -fs http://localhost:3000/api/health > /dev/null && break; sleep 1; done
curl -fsS http://localhost:3000/api/health
echo
grep '^APP_URL=' .env
