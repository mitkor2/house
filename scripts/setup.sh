#!/usr/bin/env bash
# One-command local install: dependencies, services, database, demo data.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f .env ] || sed "s|^APP_SECRET=.*|APP_SECRET=$(node -p 'require("crypto").randomBytes(48).toString("base64")')|" .env.example > .env
npm ci
# The worker prints the PDF with this browser
npx playwright install --only-shell chromium
docker compose up -d --wait
npx prisma migrate deploy
npx prisma generate
npx tsx --conditions=react-server scripts/ensure-bucket.ts
npm run db:seed
echo "Готово. Стартирайте: npm run dev и в друг терминал npm run worker"
