#!/usr/bin/env bash
# The hosting copy on this machine: bash scripts/php-dev.sh <port> [--fresh] [--no-build] [--dev]
# Own database hc_dev_<port>, own built files, storage, mail and log in .data/php-<port>. --fresh recreates and seeds the database.
set -euo pipefail
cd "$(dirname "$0")/.."
port=${1:?port}; shift; fresh=; build=1; dev=
for a in "$@"; do case $a in --fresh) fresh=1;; --no-build) build=;; --dev) dev=--dev;; esac; done
dir="$PWD/.data/php-$port"; mkdir -p "$dir/public" "$dir/log"
host=${HC_TEST_SERVER_HOST:-127.0.0.1}; dbport=${HC_TEST_SERVER_PORT:-3307}; db="hc_dev_$port"
cat > "$dir/env.sh" <<EOF
export HC_CONFIG=/nonexistent HC_DB_DSN="mysql:host=$host;port=$dbport;dbname=$db;charset=utf8mb4" HC_DB_USER=hc HC_DB_PASSWORD=hc HC_APP_SECRET=local-only-secret-0123456789-0123456789 \
  HC_APP_URL=http://localhost:$port HC_STORAGE_DIR="$dir/storage" HC_MAIL_DRIVER=file HC_MAIL_DIR="$dir/mail" HC_LOG_FILE="$dir/log/app.log" HC_TEST_URL="mysql://hc:hc@$host:$dbport/$db" HC_PUBLIC="$dir/public"
EOF
. "$dir/env.sh"
q() { php -r '$p=new PDO($argv[1],"hc","hc");$p->exec($argv[2]);' "mysql:host=$host;port=$dbport" "$1"; }
[ -z "$fresh" ] || q "DROP DATABASE IF EXISTS \`$db\`"
q "CREATE DATABASE IF NOT EXISTS \`$db\` CHARACTER SET utf8mb4"
php php/bin/migrate.php
[ -z "$fresh" ] || { rm -rf "$dir/storage" "$dir/mail"; php php/bin/seed.php --demo; }
[ -z "$build" ] || node web/build.mjs $dev
echo "<?php return '$PWD/php';" > "$dir/public/app.php"
echo "http://localhost:$port"
PHP_CLI_SERVER_WORKERS=6 exec php -d upload_max_filesize=64M -d post_max_size=64M -d memory_limit=256M -S "localhost:$port" -t "$dir/public" "$dir/public/index.php"
