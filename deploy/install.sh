#!/usr/bin/env bash
# Installs or updates the platform on a fresh Ubuntu 24.04 server. Run as root; safe to repeat.
# Reads optional settings from /root/housecheck.conf (KEY=value lines, see deploy/cloud-init.example.yaml).
set -euo pipefail
umask 077
[ "$(id -u)" = 0 ] || { echo "Стартирайте като root." >&2; exit 1; }
conf=/root/housecheck.conf; dir=/opt/housecheck; branch="${BRANCH:-main}"
get() { [ -f "$conf" ] && sed -n "s/^$1=//p" "$conf" | tail -1 | sed 's/^"\(.*\)"$/\1/' || true; }
# Single quotes keep $ and # in passwords as they are.
put() { case "$2" in *\'*) echo "$1: апостроф не се поддържа." >&2; exit 1;; esac; echo "$1='$2'"; }

export DEBIAN_FRONTEND=noninteractive
command -v docker > /dev/null && docker compose version > /dev/null 2>&1 || { apt-get update -q; apt-get install -yq docker.io docker-compose-v2 docker-buildx git openssl cron ufw; }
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
  site="$(get SITE_DOMAIN)"; app="$(get APP_DOMAIN)"; app="${app:-app.housecheck.bg}"; pg="$(openssl rand -hex 24)"
  {
    echo "POSTGRES_PASSWORD=$pg"
    echo "DATABASE_URL=postgresql://hc:$pg@db:5432/housecheck"
    echo "DOMAINS='$app${site:+, $site, www.$site}'"
    echo "APP_URL=https://$app"
    echo "SITE_URL=${site:+https://$site}"
    echo "APP_SECRET=$(openssl rand -base64 48 | tr -d '\n')"
    echo "STORAGE_DRIVER=local"
    if [ -n "$(get SMTP_HOST)" ]; then
      echo "MAIL_DRIVER=smtp"
      for k in SMTP_HOST SMTP_PORT SMTP_USER SMTP_PASSWORD MAIL_FROM; do put "$k" "$(get "$k")"; done
    else echo "MAIL_DRIVER=file"; fi
    echo "SMS_DRIVER=fake"
    echo "TRUST_PROXY=true"
    echo "SEED_DEMO=false"
  } > deploy/.env
fi
[ -f /root/housecheck-backup.key ] || openssl rand -base64 48 > /root/housecheck-backup.key
mkdir -p /var/backups/housecheck

dc() { docker compose -f deploy/compose.yml --env-file deploy/.env "$@"; }
dc build
dc run --rm migrate
if [ -n "$(get ADMIN_EMAIL)" ]; then
  dc run --rm -e ADMIN_EMAIL="$(get ADMIN_EMAIL)" -e ADMIN_NAME="$(get ADMIN_NAME)" -e ADMIN_TEMP_PASSWORD="$(get ADMIN_TEMP_PASSWORD)" web npm run -s admin:create
fi
dc up -d
echo "40 2 * * * root cd $dir && docker compose -f deploy/compose.yml --env-file deploy/.env run --rm backup > /var/log/housecheck-backup.log 2>&1" > /etc/cron.d/housecheck
chmod 644 /etc/cron.d/housecheck
docker image prune -f > /dev/null
# The passwords are already in deploy/.env and in the database.
rm -f "$conf"
echo "Готово: $(sed -n 's/^APP_URL=//p' deploy/.env)"
