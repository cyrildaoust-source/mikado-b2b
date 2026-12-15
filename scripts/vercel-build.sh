#!/usr/bin/env bash
# Neon fournit DATABASE_URL_UNPOOLED ; Prisma Postgres ou une autre base Vercel
# fournit POSTGRES_URL_NON_POOLING, POSTGRES_URL ou seulement DATABASE_URL.
set -euo pipefail
case "${VERCEL_ENV:-}" in
  production | preview) ;;
  development)
    echo "Environnement development : construction sans migration." >&2 ;;
  "")
    echo "Cible absente : VERCEL_ENV doit valoir production, preview ou development. Rien n'est migré." >&2
    exit 1 ;;
  *)
    echo "Cible inconnue « ${VERCEL_ENV} » : rien n'est migré." >&2
    exit 1 ;;
esac
if [ "$VERCEL_ENV" = "preview" ]; then
  if [ -z "${PREVIEW_DATABASE_URL_UNPOOLED:-}" ] || [ -z "${PREVIEW_DATABASE_URL:-}" ]; then
    echo "Préversion refusée : aucune base de test (préfixe PREVIEW) n'est reliée." >&2
    exit 1
  fi
  for prod in "${DATABASE_URL:-}" "${DATABASE_URL_UNPOOLED:-}" "${POSTGRES_URL:-}" "${POSTGRES_URL_NON_POOLING:-}"; do
    if [ -n "$prod" ] && { [ "$prod" = "$PREVIEW_DATABASE_URL" ] || [ "$prod" = "$PREVIEW_DATABASE_URL_UNPOOLED" ]; }; then
      echo "Préversion refusée : la base PREVIEW est aussi la base reliée sans préfixe." >&2
      exit 1
    fi
  done
  export DATABASE_URL="$PREVIEW_DATABASE_URL" DATABASE_URL_UNPOOLED="$PREVIEW_DATABASE_URL_UNPOOLED"
fi
direct="${DATABASE_URL_UNPOOLED:-${POSTGRES_URL_NON_POOLING:-${POSTGRES_URL:-${DATABASE_URL:-}}}}"
if [ -z "$direct" ]; then
  echo "Aucune base reliée : ajoutez une base Postgres (Neon ou Prisma Postgres) dans Storage." >&2
  exit 1
fi
export DATABASE_URL_UNPOOLED="$direct"
export DATABASE_URL="${DATABASE_URL:-$direct}"
if [ -n "${MIKADO_BACKEND:-}${PREVIEW_MIKADO_BACKEND:-}" ]; then
  node --import tsx scripts/check-supabase.ts
fi
npx prisma generate
npx react-router build
if [ "$VERCEL_ENV" = "production" ] || [ "$VERCEL_ENV" = "preview" ]; then
  npx prisma migrate deploy
fi
