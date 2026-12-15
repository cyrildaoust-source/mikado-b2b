#!/usr/bin/env bash
# Mesure de vitesse complète, telle qu'elle tourne sur chaque PR (.github/workflows/vitesse.yml) :
# base de démo, construction, deux serveurs de démo (architecte sur 3001, Mikado Deco sur
# 3000), poids JS de chaque page (scripts/poids-js.mjs), puis Lighthouse et temps serveur
# (scripts/mesure-vitesse.mjs), comparés aux plafonds de scripts/vitesse-budgets.json.
#
#   DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/mikado_controle bash scripts/mesure-vitesse-complet.sh [--runs 3]
#
# Les serveurs de démo tournent en NODE_ENV=development (le mode démo est refusé en
# production) : le temps serveur y est plus long qu'en ligne. La mesure sert à comparer
# deux versions sur la même machine.
set -euo pipefail
: "${DATABASE_URL:?DATABASE_URL doit viser une base Postgres locale ou de test}"
export DATABASE_URL_UNPOOLED="${DATABASE_URL_UNPOOLED:-$DATABASE_URL}"
export APP_DEMO_MODE=true APP_DEMO_CATALOGUE=reel NODE_ENV=development
export SHOPIFY_API_KEY="${SHOPIFY_API_KEY:-local-preview}" SHOPIFY_API_SECRET="${SHOPIFY_API_SECRET:-local-preview}"
export SESSION_SECRET="${SESSION_SECRET:-mesure-vitesse-local-0123456789abcdef}"
EMAIL=demo-long@local

npx prisma migrate deploy
npx tsx scripts/demo-donnees-longues.ts --email "$EMAIL"
# Construction en production : le navigateur reçoit le même React minifié qu'en ligne
# (en NODE_ENV=development, React de développement pèse 35 Ko brotli de plus).
NODE_ENV=production npx react-router build

# Un serveur resté d'une mesure précédente servirait l'ancienne construction.
for port in 3001 3000; do
  if curl -fs -o /dev/null "http://localhost:$port/"; then
    echo "Le port $port est déjà pris : arrêter l'ancien serveur avant la mesure." >&2
    exit 1
  fi
done
# node directement (pas npx) : le numéro gardé est celui du serveur, arrêté à la fin.
PORT=3001 SHOPIFY_APP_URL=http://localhost:3001 APP_MODE=standalone APP_DEMO_AS="$EMAIL" \
  node node_modules/.bin/react-router-serve ./build/server/index.js > /tmp/vitesse-3001.log 2>&1 &
archi=$!
PORT=3000 SHOPIFY_APP_URL=http://localhost:3000 \
  node node_modules/.bin/react-router-serve ./build/server/index.js > /tmp/vitesse-3000.log 2>&1 &
admin=$!
trap 'kill $archi $admin 2>/dev/null || true' EXIT
for port in 3001 3000; do
  for _ in $(seq 60); do
    curl -fs -o /dev/null "http://localhost:$port/app" && break
    sleep 1
  done
done

status=0
node scripts/poids-js.mjs --json poids-js.json --budgets scripts/vitesse-budgets.json | tee poids-js.txt || status=1
node scripts/mesure-vitesse.mjs --admin http://localhost:3000 --budgets scripts/vitesse-budgets.json "$@" || status=1
exit $status
