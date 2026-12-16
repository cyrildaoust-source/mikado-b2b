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
backend="${MIKADO_BACKEND:-}"
if [ "$VERCEL_ENV" = "preview" ]; then
  backend="${PREVIEW_MIKADO_BACKEND:-}"
fi
case "$backend" in
  "" | postgres | supabase) ;;
  *) echo "Valeur MIKADO_BACKEND inconnue." >&2; exit 1 ;;
esac
if [ "$VERCEL_ENV" = "preview" ] && [ "$backend" != "supabase" ]; then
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
if [ "$backend" = "supabase" ]; then
  # Ne jamais passer les URL calculées en arguments ni les imprimer dans les logs.
  run_step() { node --import tsx scripts/check-supabase.ts -- "$@"; }
else
  # Une installation Supabase peut coexister avec Neon avant la bascule.
  if [ -n "${SUPABASE_PROJECT_REF:-}${POSTGRES_POOLER_HOST:-}" ]; then
    direct="${DATABASE_URL_UNPOOLED:-${DATABASE_URL:-}}"
  else
    direct="${DATABASE_URL_UNPOOLED:-${POSTGRES_URL_NON_POOLING:-${POSTGRES_URL:-${DATABASE_URL:-}}}}"
  fi
  if [ -z "$direct" ]; then
    echo "Aucune base reliée : ajoutez une base Postgres (Neon ou Prisma Postgres) dans Storage." >&2
    exit 1
  fi
  export DATABASE_URL_UNPOOLED="$direct"
  export DATABASE_URL="${DATABASE_URL:-$direct}"
  run_step() { npx "$@"; }
fi
# Une autorisation de transfert ne s’applique qu’à une version de main.
# Ne jamais lancer migrate deploy sur le projet vide avant la restauration.
if [ "$VERCEL_ENV" = "preview" ] && [ "${MIKADO_PREVIEW_MIGRATION:-off}" != "off" ]; then
  node --import tsx scripts/supabase-preview.ts --validate
  run_step prisma generate
  run_step react-router build
  exec node --import tsx scripts/supabase-preview.ts
fi
if [ "$VERCEL_ENV" = "production" ] && [ "${MIKADO_MIGRATION:-off}" != "off" ]; then
  node --import tsx scripts/supabase-transfer.ts --validate
  run_step prisma generate
  if [ "$backend" = "supabase" ]; then
    run_step react-router build
  fi
  (
    if ! pg_dump --version 2>/dev/null | grep -q 'PostgreSQL) 18\.'; then
      env -i PATH="$PATH" HOME=/tmp LANG=C dnf -y --disablerepo='*' --enablerepo=amazonlinux \
        --setopt=amazonlinux.gpgcheck=1 --setopt=install_weak_deps=False install postgresql18
    fi
    node --import tsx scripts/supabase-transfer.ts
  )
  if [ "$backend" != "supabase" ]; then exec bash scripts/maintenance.sh; fi
  exit 0
fi
run_step prisma generate
if [ "${VERCEL:-}" = "1" ] && [ "$backend" = "supabase" ]; then
  if [ "$VERCEL_ENV" = "production" ] && [ -n "${SUPABASE_PROJECT_REF:-}" ]; then
    node --import tsx scripts/supabase-transfer.ts --active
  elif [ "$VERCEL_ENV" = "preview" ] && [ -n "${BETA_SUPABASE_PROJECT_REF:-}" ]; then
    node --import tsx scripts/supabase-preview.ts --active
  fi
fi
# La connexion du Marketplace seule ne déclenche jamais une écriture dans Supabase.
# Signaler les réglages à corriger sans couper le site encore servi par Neon.
if [ "$VERCEL_ENV" = "production" ] && [ "$backend" != "supabase" ] &&
   [ -n "${SUPABASE_PROJECT_REF:-}" ] && [ -n "${DATABASE_NEON_PROJECT_ID:-}" ]; then
  node --import tsx scripts/supabase-preflight.ts || echo "MIKADO_CHECK Neon reste actif"
fi
run_step react-router build
if [ "$VERCEL_ENV" = "production" ] || [ "$VERCEL_ENV" = "preview" ]; then
  run_step prisma migrate deploy
fi
if [ "$VERCEL_ENV" = "production" ] && [ "${MIKADO_BETA_CLEANUP:-off}" != "off" ]; then
  node --import tsx scripts/cleanup-beta.ts
fi
