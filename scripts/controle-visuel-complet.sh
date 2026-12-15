#!/usr/bin/env bash
# Contrôle visuel complet, tel qu'il tourne sur chaque PR (.github/workflows/controle-visuel.yml) :
# base de démo aux noms longs, construction, deux serveurs de démo (architecte sur 3001,
# Mikado Deco sur 3000), puis scripts/controle-visuel.mjs sur toutes les largeurs et
# scripts/mesure-cls.mjs (sauts de mise en page) à 375 et 1440 px.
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

visuel=0
node scripts/controle-visuel.mjs --admin http://localhost:3000 "$@" 2>&1 | tee controle-visuel.txt || visuel=$?
# Sauts de mise en page côté architecte (chargement, navigation, listes,
# clavier), sur un téléphone et un ordinateur : la mesure complète, à sept
# largeurs, se lance à part (usage en tête de scripts/mesure-cls.mjs).
sauts=0
node scripts/mesure-cls.mjs --largeurs 375,1440 --sortie /tmp/mesure-cls 2>&1 | tee -a controle-visuel.txt || sauts=$?
[ "$visuel" -ne 0 ] && exit "$visuel"
exit "$sauts"
