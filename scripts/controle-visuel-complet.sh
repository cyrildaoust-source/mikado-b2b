#!/usr/bin/env bash
# Contrôle visuel complet, tel qu'il tourne sur chaque PR (.github/workflows/controle-visuel.yml) :
# base de démo aux noms longs, construction, deux serveurs de démo (architecte sur 3001,
# Mikado Deco sur 3000 ; CONTROLE_PORT_ARCHI et CONTROLE_PORT_ADMIN les changent),
# puis scripts/controle-visuel.mjs sur toutes les largeurs.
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
ARCHI="${CONTROLE_PORT_ARCHI:-3001}" ADMIN="${CONTROLE_PORT_ADMIN:-3000}"

npx prisma migrate deploy
npx tsx scripts/demo-donnees-longues.ts --email "$EMAIL"
npx react-router build

# Sans npx : le kill de fin vise le serveur lui-même (npx le laissait tourner).
PORT=$ARCHI SHOPIFY_APP_URL=http://localhost:$ARCHI APP_MODE=standalone APP_DEMO_AS="$EMAIL" \
  ./node_modules/.bin/react-router-serve ./build/server/index.js > "/tmp/controle-$ARCHI.log" 2>&1 &
archi=$!
PORT=$ADMIN SHOPIFY_APP_URL=http://localhost:$ADMIN \
  ./node_modules/.bin/react-router-serve ./build/server/index.js > "/tmp/controle-$ADMIN.log" 2>&1 &
admin=$!
trap 'kill $archi $admin 2>/dev/null || true' EXIT
for port in "$ARCHI" "$ADMIN"; do
  for _ in $(seq 60); do
    curl -fs -o /dev/null "http://localhost:$port/app" && break
    sleep 1
  done
done

node scripts/controle-visuel.mjs --base "http://localhost:$ARCHI" --admin "http://localhost:$ADMIN" "$@" 2>&1 | tee controle-visuel.txt
exit "${PIPESTATUS[0]}"
