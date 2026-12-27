#!/usr/bin/env bash
# Nightly database archive. Usage: DATABASE_URL=... BACKUP_DIR=/backups scripts/backup.sh
# Encrypted when BACKUP_PASSPHRASE_FILE is set (do that in production: the archive holds personal data).
set -euo pipefail
umask 077
: "${DATABASE_URL:?}" "${BACKUP_DIR:?}"
mkdir -p "$BACKUP_DIR"
out="$BACKUP_DIR/housecheck-$(date -u +%Y%m%dT%H%M%SZ).dump"
tmp="$out.partial"; trap 'rm -f "$tmp"' EXIT
pg_dump --format=custom --no-owner --exclude-schema=pgboss "$DATABASE_URL" > "$tmp"
pg_restore --list "$tmp" > /dev/null
if [ -n "${BACKUP_PASSPHRASE_FILE:-}" ]; then
  openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -salt -pass "file:$BACKUP_PASSPHRASE_FILE" -in "$tmp" -out "$out.enc"; out="$out.enc"
else
  mv "$tmp" "$out"
fi
# Photos and PDF files, when they live on this server.
if [ -d "${FILES_DIR:-}/storage" ]; then
  files="$BACKUP_DIR/housecheck-$(basename "$out" | sed 's/^housecheck-//; s/\..*//').files.tar"
  if [ -n "${BACKUP_PASSPHRASE_FILE:-}" ]; then
    tar -C "$FILES_DIR" -cf - storage | openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -salt -pass "file:$BACKUP_PASSPHRASE_FILE" -out "$files.enc.partial"
    mv "$files.enc.partial" "$files.enc"
  else
    tar -C "$FILES_DIR" -cf "$files.partial" storage && mv "$files.partial" "$files"
  fi
fi
# Old archives also hold erased clients, so they must not live forever.
find "$BACKUP_DIR" -name 'housecheck-*.dump*' -mtime "+${BACKUP_KEEP_DAYS:-30}" -delete
# Every files archive holds all the files, so a few are enough and a month of them would fill the disk.
find "$BACKUP_DIR" -name 'housecheck-*.files.tar*' -mtime "+${BACKUP_FILES_KEEP_DAYS:-3}" -delete
echo "$out"
