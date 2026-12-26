#!/usr/bin/env bash
# Restores an archive into an EMPTY database. Usage: DATABASE_URL=<empty db> scripts/restore.sh <archive>
set -euo pipefail
umask 077
: "${DATABASE_URL:?}"; src="${1:?archive}"
tables=$(psql "$DATABASE_URL" -Atc "select count(*) from information_schema.tables where table_schema='public'")
[ "$tables" = 0 ] || { echo "Базата не е празна. Създайте нова и опитайте пак." >&2; exit 1; }
if [[ "$src" == *.enc ]]; then
  tmp=$(mktemp); trap 'rm -f "$tmp"' EXIT
  openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -pass "file:${BACKUP_PASSPHRASE_FILE:?}" -in "$src" -out "$tmp"; src="$tmp"
fi
pg_restore --no-owner --exit-on-error --single-transaction --dbname="$DATABASE_URL" "$src"
echo "Възстановено."
