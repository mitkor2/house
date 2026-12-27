#!/usr/bin/env bash
# Installs or updates the platform on a fresh Ubuntu 24.04 server. Run as root; safe to repeat.
# Reads optional settings from /root/housecheck.conf (KEY=value lines, see deploy/cloud-init.example.yaml).
set -euo pipefail
umask 077
[ "$(id -u)" = 0 ] || { echo "Стартирайте като root." >&2; exit 1; }
conf=/root/housecheck.conf; dir=/opt/housecheck; branch="${BRANCH:-main}"
fail() { echo "$1" >&2; exit 1; }
get() { [ ! -f "$conf" ] || sed -n "s/^$1=//p" "$conf" | tail -1 | sed 's/[[:space:]]*$//; s/^"\(.*\)"$/\1/'; }
# Single quotes keep $ and # in passwords as they are.
put() { case "$2" in *\'*|*\\) fail "$1: апостроф и обратна черта накрая не се поддържат.";; esac; echo "$1='$2'"; }
host() { get "$1" | sed 's#^https*://##; s#/.*##'; }

export ADMIN_EMAIL="$(get ADMIN_EMAIL)" ADMIN_NAME="$(get ADMIN_NAME)" ADMIN_TEMP_PASSWORD="$(get ADMIN_TEMP_PASSWORD)"
[ -z "$ADMIN_EMAIL" ] || [ "${#ADMIN_TEMP_PASSWORD}" -ge 12 ] || fail "ADMIN_TEMP_PASSWORD: поне 12 знака."

s3="$(get S3_ENDPOINT)"
if [ -n "$s3" ]; then
  case "$s3" in https://*) ;; *) fail "S3_ENDPOINT: трябва да започва с https://";; esac
  for k in S3_BUCKET S3_ACCESS_KEY S3_SECRET_KEY; do [ -n "$(get $k)" ] || fail "$k: липсва."; done
fi

export DEBIAN_FRONTEND=noninteractive
# A new server is often still installing its own updates: wait for them.
apt() { apt-get -q -o DPkg::Lock::Timeout=600 -o Acquire::Retries=5 "$@"; }
for _ in $(seq 30); do apt update && break; sleep 10; done
apt install -y git openssl cron ufw
docker compose version > /dev/null 2>&1 || apt install -y docker.io docker-compose-v2 docker-buildx
# Building needs more memory than a small server has.
if ! swapon --show | grep -q .; then fallocate -l 3G /swapfile; chmod 600 /swapfile; mkswap /swapfile > /dev/null; swapon /swapfile; grep -q /swapfile /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab; fi
if command -v ufw > /dev/null; then ufw allow OpenSSH > /dev/null; ufw allow 80/tcp > /dev/null; ufw allow 443 > /dev/null; ufw --force enable > /dev/null; fi

# Readable files: the app in the container does not run as root.
(
  umask 022
  if [ -d $dir/.git ]; then git -C $dir fetch -q origin "$branch"; git -C $dir checkout -q -B "$branch" FETCH_HEAD
  else git clone -q -b "$branch" https://github.com/mitkor2/house.git $dir; fi
)
cd $dir

if [ ! -f deploy/.env ]; then
  site="$(host SITE_DOMAIN)"; app="$(host APP_DOMAIN)"; app="${app:-app.housecheck.bg}"; pg="$(openssl rand -hex 24)"
  {
    echo "POSTGRES_PASSWORD=$pg"
    echo "DATABASE_URL=postgresql://hc:$pg@db:5432/housecheck"
    echo "DOMAINS='$app${site:+, $site, www.$site}'"
    echo "APP_URL=https://$app"
    echo "SITE_URL=${site:+https://$site}"
    echo "APP_SECRET=$(openssl rand -base64 48 | tr -d '\n')"
    if [ -n "$s3" ]; then
      echo "STORAGE_DRIVER=s3"
      region="$(get S3_REGION)"; put S3_REGION "${region:-auto}"
      for k in S3_ENDPOINT S3_BUCKET S3_ACCESS_KEY S3_SECRET_KEY; do put "$k" "$(get "$k")"; done
    else echo "STORAGE_DRIVER=local"; fi
    if [ -n "$(get SMTP_HOST)" ]; then
      echo "MAIL_DRIVER=smtp"
      for k in SMTP_HOST SMTP_USER SMTP_PASSWORD; do put "$k" "$(get "$k")"; done
      port="$(get SMTP_PORT)"; put SMTP_PORT "${port:-465}"
      from="$(get MAIL_FROM)"; put MAIL_FROM "${from:-House Check <$(get SMTP_USER)>}"
    else echo "MAIL_DRIVER=file"; fi
    echo "SMS_DRIVER=fake"
    echo "TRUST_PROXY=true"
    echo "SEED_DEMO=false"
  } > deploy/.env.new
  # Only a complete file counts, otherwise the next run would keep half of it.
  mv deploy/.env.new deploy/.env
fi
[ -f /root/housecheck-backup.key ] || openssl rand -base64 48 > /root/housecheck-backup.key
mkdir -p /var/backups/housecheck

dc() { docker compose -f deploy/compose.yml --env-file deploy/.env "$@"; }
dc build web
dc run --rm --no-deps web npm run -s storage:check
dc run --rm migrate
dc up -d --wait --wait-timeout 180
# Reads a new Caddyfile and asks for the certificates again at once.
dc restart proxy
echo "40 2 * * * root cd $dir && docker compose -f deploy/compose.yml --env-file deploy/.env run --rm backup > /var/log/housecheck-backup.log 2>&1" > /etc/cron.d/housecheck
chmod 644 /etc/cron.d/housecheck
if [ -n "$ADMIN_EMAIL" ]; then dc run --rm -e ADMIN_EMAIL -e ADMIN_NAME -e ADMIN_TEMP_PASSWORD web npm run -s admin:create; fi
# Only leftovers of earlier builds. Volumes with data are never touched.
docker image prune -f > /dev/null; docker builder prune -f --filter until=720h > /dev/null
# The passwords are already in deploy/.env and in the database.
rm -f "$conf"
echo "Готово: $(sed -n 's/^APP_URL=//p' deploy/.env)"
