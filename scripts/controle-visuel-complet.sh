#!/usr/bin/env bash
set -euo pipefail
: "${DATABASE_URL:?DATABASE_URL doit viser une base Postgres locale ou de test}"
export DATABASE_URL_UNPOOLED="${DATABASE_URL_UNPOOLED:-$DATABASE_URL}"
export APP_DEMO_MODE=true APP_DEMO_CATALOGUE=reel NODE_ENV=development
export SHOPIFY_API_KEY="${SHOPIFY_API_KEY:-local-preview}" SHOPIFY_API_SECRET="${SHOPIFY_API_SECRET:-local-preview}"
export SESSION_SECRET="${SESSION_SECRET:-controle-visuel-local-0123456789abcdef}"
EMAIL=demo-long@local

npx prisma migrate deploy
npx tsx scripts/demo-donnees-longues.ts --email "$EMAIL"
npx react-router build

PORT=3001 SHOPIFY_APP_URL=http://localhost:3001 APP_MODE=standalone APP_DEMO_AS="$EMAIL" \
  npx react-router-serve ./build/server/index.js > /tmp/controle-3001.log 2>&1 &
archi=$!
PORT=3000 SHOPIFY_APP_URL=http://localhost:3000 \
  npx react-router-serve ./build/server/index.js > /tmp/controle-3000.log 2>&1 &
admin=$!
trap 'kill $archi $admin 2>/dev/null || true' EXIT
for port in 3001 3000; do
  for _ in $(seq 60); do
    curl -fs -o /dev/null "http://localhost:$port/app" && break
    sleep 1
  done
done

node scripts/controle-visuel.mjs --admin http://localhost:3000 "$@" 2>&1 | tee controle-visuel.txt
exit "${PIPESTATUS[0]}"
