#!/usr/bin/env bash
# Contrôle visuel complet, tel qu'il tourne sur chaque PR (.github/workflows/controle-visuel.yml) :
# base de démo aux noms longs, construction, deux serveurs de démo (architecte sur 3001,
# Mikado Deco sur 3000), puis scripts/controle-visuel.mjs sur toutes les largeurs.
#
#   DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/mikado_controle bash scripts/controle-visuel-complet.sh
#
# La base doit être locale ou de test : le remplissage refuse toute autre adresse.
# Le rapport est écrit dans controle-visuel.txt ; code de sortie 1 s'il reste un défaut.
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

# Le serveur lancé sans npx : $! est son propre processus, que le trap arrête
# (sous npx, le node enfant survivait et gardait les ports 3000 et 3001).
PORT=3001 SHOPIFY_APP_URL=http://localhost:3001 APP_MODE=standalone APP_DEMO_AS="$EMAIL" \
  ./node_modules/.bin/react-router-serve ./build/server/index.js > /tmp/controle-3001.log 2>&1 &
archi=$!
PORT=3000 SHOPIFY_APP_URL=http://localhost:3000 \
  ./node_modules/.bin/react-router-serve ./build/server/index.js > /tmp/controle-3000.log 2>&1 &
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
