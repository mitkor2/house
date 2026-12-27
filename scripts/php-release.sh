#!/usr/bin/env bash
# Builds what goes to the hosting: .data/release/app.zip (php/, outside the web folder) and public.zip (both web folders).
# No secrets inside: they are in config.php on the hosting (php/config.example.php). Test tools stay here.
set -euo pipefail
cd "$(dirname "$0")/.."
out="$PWD/.data/release"; rm -rf "$out"; mkdir -p "$out/app/php" "$out/public"
(cd php && composer install --no-dev --optimize-autoloader --no-interaction -q)
(cd php && tar cf - --exclude=./public --exclude=./bin/bridge.php --exclude=./vendor/mpdf/mpdf/ttfonts --exclude='./vendor/*/*/tests' --exclude='./vendor/*/*/samples' --exclude='./vendor/*/*/docs' .) | tar xf - -C "$out/app/php"
cp checklist.json "$out/app/php/"
mkdir -p "$out/app/php/vendor/mpdf/mpdf/ttfonts"
HC_PUBLIC="$out/public" node web/build.mjs
git rev-parse HEAD > "$out/app/php/VERSION"
(cd "$out/app" && zip -qr ../app.zip php); (cd "$out/public" && zip -qr ../public.zip .)
ls -la "$out"/*.zip
