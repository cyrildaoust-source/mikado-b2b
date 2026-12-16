#!/usr/bin/env bash
# Contrôle visuel complet, tel qu'il tourne sur chaque PR (.github/workflows/controle-visuel.yml) :
# base de démo aux noms longs, construction, deux serveurs de démo (architecte sur 3001,
# Mikado Deco sur 3000 ; CONTROLE_PORT_ARCHI et CONTROLE_PORT_ADMIN les changent),
# puis scripts/controle-visuel.mjs sur toutes les largeurs et la mesure des sauts à 375 et 1440 px.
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
PAGINE="${CONTROLE_PORT_PAGINE:-3002}"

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
# Les 34 produits de la démo tiennent sur une seule page au format normal.
CATALOG_PAGE_SIZE=8 PORT=$PAGINE SHOPIFY_APP_URL=http://localhost:$PAGINE APP_MODE=standalone APP_DEMO_AS="$EMAIL" \
  ./node_modules/.bin/react-router-serve ./build/server/index.js > "/tmp/controle-$PAGINE.log" 2>&1 &
pagine=$!
trap 'kill $archi $admin $pagine 2>/dev/null || true' EXIT
for port in "$ARCHI" "$ADMIN" "$PAGINE"; do
  for _ in $(seq 60); do
    curl -fs -o /dev/null "http://localhost:$port/app" && break
    sleep 1
  done
done

visuel=0
node scripts/controle-visuel.mjs --base "http://localhost:$ARCHI" --admin "http://localhost:$ADMIN" "$@" 2>&1 | tee controle-visuel.txt || visuel=$?
# Sauts de mise en page côté architecte (chargement, navigation, listes,
# clavier), sur un téléphone et un ordinateur : la mesure complète, à sept
# largeurs, se lance à part (usage en tête de scripts/mesure-cls.mjs).
sauts=0
node scripts/mesure-cls.mjs --base "http://localhost:$ARCHI" --pagination "http://localhost:$PAGINE" \
  --largeurs 375,1440 --sortie /tmp/mesure-cls 2>&1 | tee -a controle-visuel.txt || sauts=$?
dessin=0
node scripts/controle-dessin.mjs "http://localhost:$ARCHI" 2>&1 | tee -a controle-visuel.txt || dessin=$?
[ "$visuel" -ne 0 ] && exit "$visuel"
[ "$sauts" -ne 0 ] && exit "$sauts"
exit "$dessin"
