#!/usr/bin/env bash
# Isolated copy for parallel work: own branch, database, port and storage. Usage: scripts/worktree.sh <name> <port>
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"; dir="$root/../wt/$1"; db="hc_$1"
git -C "$root" worktree add -B "wt/$1" "$dir" HEAD
cp -al "$root/node_modules" "$dir/node_modules"
sed -e "s|/housecheck\$|/$db|" -e "s|localhost:3000|localhost:$2|" "$root/.env" > "$dir/.env"
echo "PORT=$2" >> "$dir/.env"
cd "$dir"
npx prisma migrate deploy && npx prisma generate && npm run -s db:seed
