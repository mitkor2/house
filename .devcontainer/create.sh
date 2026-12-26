#!/usr/bin/env bash
# Prepares a test copy once: settings, packages, database with demo data, production build.
set -euo pipefail
cd "$(dirname "$0")/.."
url="http://localhost:3000"
[ -z "${CODESPACE_NAME:-}" ] || url="https://$CODESPACE_NAME-3000.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-app.github.dev}"
secret="$(node -p 'require("crypto").randomBytes(48).toString("base64")')"
sed -e "s|^APP_SECRET=.*|APP_SECRET=$secret|" -e "s|^APP_URL=.*|APP_URL=$url|" -e "s|localhost:5433|localhost:5432|" -e "s|^STORAGE_DRIVER=.*|STORAGE_DRIVER=local|" .env.example > .env
[ -z "${CODESPACE_NAME:-}" ] || echo 'TEST_ORIGIN=http://localhost:3000' >> .env
npm ci
npx prisma migrate deploy
npx prisma generate
npm run db:seed
npm run build
