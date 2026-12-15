#!/usr/bin/env bash
# Banc de vérification de Mikado Pro : une base Postgres jetable, une construction,
# deux serveurs de démo (architecte et Mikado Deco) sur des ports à part.
#
#   verif.sh lancer     [--sans-build]   base neuve, données aux noms longs, build, serveurs
#   verif.sh docteur                     l'instance est-elle la nôtre, à jour et utilisable ?
#   verif.sh env                         variables à exporter pour un script Playwright
#   verif.sh arreter                     arrête nos serveurs, supprime la base ; garde les preuves
#
# Variables (toutes facultatives) :
#   VERIF_RUN        nom de l'exécution (défaut : verif)         -> base mikado_verif_<run>
#   VERIF_PORT_ARCHI port de la vue architecte (défaut : 3201)
#   VERIF_PORT_ADMIN port de la vue Mikado Deco (défaut : 3200)
#   VERIF_PG         serveur Postgres existant à utiliser (ex. postgresql://postgres:postgres@127.0.0.1:5432).
#                    Sans lui, le banc crée son propre Postgres jetable (initdb, port VERIF_PORT_PG,
#                    défaut 54329) quand les binaires Postgres sont là : Homebrew, Postgres.app,
#                    /usr/lib/postgresql. Sinon, ou en root, il prend postgres:postgres@127.0.0.1:5432.
#   VERIF_ETAT       dossier d'état (défaut : /tmp/mikado-verif/<run>)
#   VERIF_PREUVES    dossier des preuves (défaut : /tmp/mikado-preuves/<run>), jamais effacé
#
# Les ports 3000 et 3001 restent à scripts/controle-visuel-complet.sh et à la CI.
set -euo pipefail

RUN="${VERIF_RUN:-verif}"
PORT_ARCHI="${VERIF_PORT_ARCHI:-3201}"
PORT_ADMIN="${VERIF_PORT_ADMIN:-3200}"
PORT_PG="${VERIF_PORT_PG:-54329}"
ETAT="${VERIF_ETAT:-/tmp/mikado-verif/$RUN}"
PREUVES="${VERIF_PREUVES:-/tmp/mikado-preuves/$RUN}"
BASE="mikado_verif_${RUN//[^a-zA-Z0-9_]/_}"
EMAIL_ARCHI="demo-long@local"
RACINE="$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
cd "$RACINE"

# Dossier des binaires Postgres (initdb, pg_ctl, psql), même hors du PATH : sur Mac,
# Homebrew « postgresql@16 » est keg-only et Postgres.app n'ajoute rien au PATH.
pg_bin() {
  local d
  if d=$(command -v initdb 2>/dev/null); then dirname "$d"; return; fi
  for d in $(ls -d /usr/lib/postgresql/*/bin /opt/homebrew/opt/postgresql@*/bin /usr/local/opt/postgresql@*/bin \
             /opt/homebrew/opt/postgresql/bin /usr/local/opt/postgresql/bin \
             /Applications/Postgres.app/Contents/Versions/latest/bin 2>/dev/null | sort -V -r); do
    [ -x "$d/initdb" ] && { echo "$d"; return; }
  done
}
PGBIN="$(pg_bin || true)"
[ -n "$PGBIN" ] && export PATH="$PGBIN:$PATH"

# Serveur Postgres du banc : choisi au lancement, relu ensuite dans $ETAT/pg.url.
if [ -n "${VERIF_PG:-}" ]; then PG="$VERIF_PG"; MODE_PG=externe
elif [ -f "$ETAT/pg.url" ]; then PG="$(cat "$ETAT/pg.url")"; MODE_PG="$(cat "$ETAT/pg.mode")"
elif [ -n "$PGBIN" ] && [ "$(id -u)" != 0 ]; then PG="postgresql://postgres@127.0.0.1:$PORT_PG"; MODE_PG=propre
else PG="postgresql://postgres:postgres@127.0.0.1:5432"; MODE_PG=externe
fi
DB_URL="$PG/$BASE"

case "$PG" in
  *@127.0.0.1:*|*@localhost:*|*@localhost/*|*@127.0.0.1/*) ;;
  *) echo "Refusé : VERIF_PG doit viser un Postgres local ($PG)." >&2; exit 2 ;;
esac

export DATABASE_URL="$DB_URL" DATABASE_URL_UNPOOLED="$DB_URL"
export APP_DEMO_MODE=true APP_DEMO_CATALOGUE="${APP_DEMO_CATALOGUE:-reel}" NODE_ENV=development
export SHOPIFY_API_KEY=local-preview SHOPIFY_API_SECRET=local-preview
export SESSION_SECRET=verif-mikado-local-0123456789abcdef

# Commit, plus empreinte des modifications non commitées de app/ et prisma/.
signature() {
  echo "$(git rev-parse --short HEAD) $( (git diff HEAD -- app prisma; git ls-files -o --exclude-standard app prisma | xargs -r cat) | git hash-object --stdin | cut -c1-12)"
}

pid_vivant() { [ -f "$1" ] && kill -0 "$(cat "$1")" 2>/dev/null; }
# Pid qui écoute sur un port TCP local ; « ? » si aucun outil ne le dit.
port_tenu_par() {
  if command -v lsof >/dev/null; then lsof -nP -t -iTCP:"$1" -sTCP:LISTEN 2>/dev/null | head -1
  elif command -v ss >/dev/null; then ss -ltnpH "sport = :$1" 2>/dev/null | grep -o 'pid=[0-9]*' | head -1 | cut -d= -f2
  else echo "?"; fi
}

port_pris() { curl -s -o /dev/null --max-time 2 "http://127.0.0.1:$1/" ; }

attendre() { # port, journal
  for _ in $(seq 90); do
    if [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "http://127.0.0.1:$1/health")" = 200 ] &&
       curl -fs -o /dev/null --max-time 20 "http://127.0.0.1:$1/app"; then return 0; fi
    sleep 1
  done
  echo "Le serveur du port $1 n'est pas prêt après 90 s. Fin du journal $2 :" >&2
  tail -20 "$2" >&2
  return 1
}

# Postgres jetable du banc : son propre dossier et son propre port, aucun réglage
# du Postgres de la machine n'est lu ni modifié. initdb refuse de tourner en root.
pg_demarrer() {
  if [ "$MODE_PG" = propre ]; then
    if ! [ -f "$ETAT/pg/PG_VERSION" ]; then
      "$PGBIN/initdb" -D "$ETAT/pg" -U postgres --auth=trust -E UTF8 --locale=C > "$ETAT/initdb.log" 2>&1 \
        || { tail -20 "$ETAT/initdb.log" >&2; exit 1; }
    fi
    "$PGBIN/pg_ctl" -D "$ETAT/pg" -l "$ETAT/postgres.log" -w \
      -o "-p $PORT_PG -k $ETAT -c listen_addresses=127.0.0.1" start > /dev/null \
      || { tail -20 "$ETAT/postgres.log" >&2; exit 1; }
  fi
  if ! psql "$PG/postgres" -qtAc "select 1" > /dev/null 2>&1; then
    echo "Postgres injoignable : $PG" >&2
    echo "Installe Postgres (brew install postgresql@16, ou Postgres.app) pour que le banc ait le sien," >&2
    echo "ou démarre un serveur local et passe VERIF_PG=postgresql://<utilisateur>:<mot de passe>@127.0.0.1:5432." >&2
    exit 1
  fi
  echo "$PG" > "$ETAT/pg.url"; echo "$MODE_PG" > "$ETAT/pg.mode"
}

lancer() {
  local build=1
  [ "${1:-}" = "--sans-build" ] && build=0
  for p in "$PORT_ARCHI" "$PORT_ADMIN"; do
    if port_pris "$p"; then
      echo "Le port $p répond déjà. Lance « verif.sh docteur » ou « verif.sh arreter », ou choisis VERIF_PORT_*." >&2
      exit 1
    fi
  done
  mkdir -p "$ETAT" "$PREUVES"
  [ -d node_modules ] || npm ci --no-audit --no-fund
  if ! node -e "require('playwright').chromium.launch().then(b=>b.close())" > /dev/null 2>&1; then
    echo "Chromium de Playwright introuvable : lance « npx playwright install chromium », puis relance." >&2
    exit 1
  fi
  if ! command -v psql > /dev/null; then
    echo "psql introuvable : installe Postgres (brew install postgresql@16, ou Postgres.app)." >&2
    exit 1
  fi
  pg_demarrer
  psql "$PG/postgres" -qtAc "select 1 from pg_database where datname='$BASE'" | grep -q 1 \
    && psql "$PG/postgres" -qc "drop database \"$BASE\" with (force)"
  psql "$PG/postgres" -qc "create database \"$BASE\""
  npx prisma migrate deploy > "$ETAT/migrate.log" 2>&1 || { tail -20 "$ETAT/migrate.log" >&2; exit 1; }
  npx tsx scripts/demo-donnees-longues.ts --email "$EMAIL_ARCHI" | tee "$ETAT/donnees.log"
  if [ "$build" = 1 ] || [ ! -f build/server/index.js ]; then
    npx react-router build > "$ETAT/build.log" 2>&1 || { tail -30 "$ETAT/build.log" >&2; exit 1; }
  fi
  signature > "$ETAT/signature"
  PORT="$PORT_ARCHI" SHOPIFY_APP_URL="http://localhost:$PORT_ARCHI" APP_MODE=standalone APP_DEMO_AS="$EMAIL_ARCHI" \
    nohup node node_modules/.bin/react-router-serve ./build/server/index.js > "$ETAT/archi.log" 2>&1 &
  echo $! > "$ETAT/archi.pid"
  PORT="$PORT_ADMIN" SHOPIFY_APP_URL="http://localhost:$PORT_ADMIN" \
    nohup node node_modules/.bin/react-router-serve ./build/server/index.js > "$ETAT/admin.log" 2>&1 &
  echo $! > "$ETAT/admin.pid"
  attendre "$PORT_ARCHI" "$ETAT/archi.log"
  attendre "$PORT_ADMIN" "$ETAT/admin.log"
  echo "Prêt. Architecte : http://localhost:$PORT_ARCHI/app  Mikado Deco : http://localhost:$PORT_ADMIN/app"
  echo "Preuves : $PREUVES"
}

docteur() {
  local ok=0
  for vue in archi admin; do
    local port; port=$([ $vue = archi ] && echo "$PORT_ARCHI" || echo "$PORT_ADMIN")
    if ! pid_vivant "$ETAT/$vue.pid"; then echo "KO $vue : aucun serveur lancé par verif.sh ($ETAT/$vue.pid)"; ok=1; continue; fi
    local pid; pid=$(cat "$ETAT/$vue.pid")
    local tient
    tient=$(port_tenu_par "$port")
    if [ "$tient" = "?" ]; then
      echo "-- $vue : ni lsof ni ss, propriétaire du port $port non contrôlé"
    elif [ "$tient" != "$pid" ]; then
      echo "KO $vue : le port $port est tenu par « $tient », pas par notre processus $pid"; ok=1; continue
    fi
    local sante; sante=$(curl -s --max-time 5 "http://127.0.0.1:$port/health" || true)
    [ "$sante" = '{"status":"ok"}' ] || { echo "KO $vue : /health répond « $sante »"; ok=1; continue; }
    echo "OK $vue : pid $pid, http://localhost:$port, base $BASE ($([ "$MODE_PG" = propre ] && echo "Postgres du banc, port $PORT_PG" || echo "Postgres $PG"))"
  done
  local nom; nom=$(curl -s --max-time 20 "http://127.0.0.1:$PORT_ARCHI/app/compte" | grep -o "Vandenbroucke-de Wouters" | head -1 || true)
  [ -n "$nom" ] && echo "OK architecte : l'outil est vu par $EMAIL_ARCHI" || { echo "KO architecte : /app/compte ne montre pas le compte $EMAIL_ARCHI"; ok=1; }
  if [ -f "$ETAT/signature" ]; then
    if [ "$(cat "$ETAT/signature")" = "$(signature)" ]; then
      echo "OK construction : $(cat "$ETAT/signature") (commit, empreinte des modifications)"
    else
      echo "KO construction : construite sur $(cat "$ETAT/signature"), le code est à $(signature). Relance : verif.sh arreter && verif.sh lancer"; ok=1
    fi
  fi
  return $ok
}

env_() {
  echo "export VERIF_ARCHI=http://localhost:$PORT_ARCHI VERIF_ADMIN=http://localhost:$PORT_ADMIN VERIF_PREUVES=$PREUVES DATABASE_URL=$DB_URL${PGBIN:+ PATH=$PGBIN:\$PATH}"
}

arreter() {
  for vue in archi admin; do
    if pid_vivant "$ETAT/$vue.pid"; then kill "$(cat "$ETAT/$vue.pid")" && echo "arrêté : $vue ($(cat "$ETAT/$vue.pid"))"; fi
    rm -f "$ETAT/$vue.pid"
  done
  if [ "$MODE_PG" = propre ]; then
    [ -f "$ETAT/pg/postmaster.pid" ] && "$PGBIN/pg_ctl" -D "$ETAT/pg" -m fast stop > /dev/null && echo "Postgres du banc arrêté (port $PORT_PG)"
  else
    psql "$PG/postgres" -qc "drop database if exists \"$BASE\" with (force)" 2>/dev/null && echo "base supprimée : $BASE"
  fi
  rm -rf "$ETAT"
  [ -d "$PREUVES" ] && echo "preuves gardées : $PREUVES ($(find "$PREUVES" -type f | wc -l) fichiers)"
  return 0
}

case "${1:-}" in
  lancer) shift; lancer "$@" ;;
  docteur) docteur ;;
  env) env_ ;;
  arreter) arreter ;;
  *) sed -n '2,18p' "$0"; exit 2 ;;
esac
