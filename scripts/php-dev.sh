#!/usr/bin/env bash
# The hosting copy on this machine: bash scripts/php-dev.sh <port> [--fresh] [--no-build] [--dev]
# Own database hc_dev_<port>, own built files, storage, mail and log in .data/php-<port>. --fresh recreates and seeds the database.
# Also starts the test bridge on <port>+1000 (scripts/php-run.mjs uses it) and runs queued jobs every two seconds.
set -euo pipefail
cd "$(dirname "$0")/.."
port=${1:?port}; shift; fresh=; build=1; dev=
for a in "$@"; do case $a in --fresh) fresh=1;; --no-build) build=;; --dev) dev=--dev;; esac; done
dir="$PWD/.data/php-$port"; mkdir -p "$dir/public" "$dir/log"
host=${HC_TEST_SERVER_HOST:-127.0.0.1}; dbport=${HC_TEST_SERVER_PORT:-3307}; db="hc_dev_$port"; bridge=$((port + 1000))
cat > "$dir/env.sh" <<EOF
export HC_CONFIG=/nonexistent HC_DB_DSN="mysql:host=$host;port=$dbport;dbname=$db;charset=utf8mb4" HC_DB_USER=hc HC_DB_PASSWORD=hc HC_APP_SECRET=local-only-secret-0123456789-0123456789 \
  HC_APP_URL=http://localhost:$port HC_STORAGE_DIR="$dir/storage" HC_MAIL_DRIVER=file HC_MAIL_DIR="$dir/mail" HC_TMP_DIR="$dir/tmp" HC_LOG_FILE="$dir/log/app.log" HC_TEST_URL="mysql://hc:hc@$host:$dbport/$db" HC_PUBLIC="$dir/public" HC_BRIDGE_PORT=$bridge
EOF
. "$dir/env.sh"
q() { php -r '$p=new PDO($argv[1],"hc","hc");$p->exec($argv[2]);' "mysql:host=$host;port=$dbport" "$1"; }
[ -z "$fresh" ] || q "DROP DATABASE IF EXISTS \`$db\`"
q "CREATE DATABASE IF NOT EXISTS \`$db\` CHARACTER SET utf8mb4"
php php/bin/migrate.php
[ -z "$fresh" ] || { rm -rf "$dir/storage" "$dir/mail"; php php/bin/seed.php --demo; }
[ -z "$build" ] || node web/build.mjs $dev
echo "<?php return '$PWD/php';" > "$dir/public/app.php"
# The servers fork workers, so each gets its own process group and the whole group ends with this script.
pids=()
trap 'for p in "${pids[@]}"; do kill -- "-$p" 2>/dev/null || true; done' EXIT
trap 'exit 0' INT TERM HUP
PHP_CLI_SERVER_WORKERS=6 setsid php -d upload_max_filesize=64M -d post_max_size=64M -d memory_limit=256M -S "localhost:$port" -t "$dir/public" "$dir/public/index.php" & pids+=($!)
HC_TEST=true PHP_CLI_SERVER_WORKERS=4 setsid php -d memory_limit=512M -S "127.0.0.1:$bridge" php/bin/bridge.php >/dev/null 2>&1 & pids+=($!)
setsid bash -c "while sleep 2; do php -r 'require \"php/src/bootstrap.php\"; HC\\run_jobs(20);' >/dev/null 2>&1; done" & pids+=($!)
echo "http://localhost:$port"
wait -n
