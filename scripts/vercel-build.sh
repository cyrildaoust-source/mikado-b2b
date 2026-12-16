#!/usr/bin/env bash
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

if [ "$VERCEL_ENV" = "development" ] && [ "${MIKADO_BACKEND:-postgres}" = "postgres" ]; then
  run_step() { npx "$@"; }
else
  # Valider Supabase avant toute commande. Les URL restent dans le processus enfant.
  run_step() { node --import tsx scripts/check-supabase.ts -- "$@"; }
fi

if [ "$VERCEL_ENV" = "preview" ] && [ "${MIKADO_PREVIEW_MIGRATION:-off}" != "off" ]; then
  node --import tsx scripts/supabase-preview.ts --validate
  run_step prisma generate
  run_step react-router build
  exec node --import tsx scripts/supabase-preview.ts
fi

run_step prisma generate
if [ "${VERCEL:-}" = "1" ]; then
  case "$VERCEL_ENV" in
    production) node --import tsx scripts/check-production.ts ;;
    preview) node --import tsx scripts/supabase-preview.ts --active ;;
  esac
fi
run_step react-router build
if [ "$VERCEL_ENV" != "development" ]; then
  run_step prisma migrate deploy
fi
