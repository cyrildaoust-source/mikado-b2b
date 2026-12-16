#!/usr/bin/env bash
# Uniquement dans un répertoire de build Vercel éphémère, sans importer les routes Mikado.
set -euo pipefail
[[ "${VERCEL:-}" == 1 && "${VERCEL_ENV:-}" == production ]] || exit 1
[[ "${MIKADO_MIGRATION:-}" == freeze/* && "${VERCEL_GIT_COMMIT_SHA:-}" =~ ^[0-9a-f]{40}$ ]] || exit 1
# Construire dans un projet temporaire sans toucher au code de l’application.
root=$PWD
work=$(mktemp -d "$root/.mikado-maintenance.XXXXXXXX")
cp package.json tsconfig.json vercel.json "$work"
ln -s "$root/node_modules" "$work/node_modules"
cd "$work"
mkdir maintenance
cat > react-router.config.ts <<'EOF'
import { vercelPreset } from "@vercel/react-router/vite";
export default { ssr: true, appDirectory: "maintenance", routeDiscovery: { mode: "initial" }, presets: [vercelPreset()] };
EOF
cat > vite.config.ts <<'EOF'
import { reactRouter } from "@react-router/dev/vite";
export default { publicDir: false, plugins: [reactRouter()] };
EOF
echo 'export default [{ path: "*", file: "all.tsx" }];' > maintenance/routes.ts
echo 'export default function Placeholder() { return null } export function action() { return null }' > maintenance/root.tsx
cp maintenance/root.tsx maintenance/all.tsx
cat > maintenance/entry.server.tsx <<'EOF'
function maintenance() {
  return new Response(`<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Mikado Pro · Maintenance</title>
  <style>body{display:grid;place-items:center;min-height:100svh;margin:0;background:#f4f2ee;color:#16181a;font:1rem/1.5 system-ui}main{max-width:29rem;padding:2rem}h1{font-size:1.75rem;line-height:1.2}</style>
  <main><strong>Mikado Pro</strong><h1>Maintenance en cours</h1><p>Merci de réessayer dans quelques minutes.</p></main></html>`, {
    status: 503,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Retry-After": "300",
      "X-Mikado-Maintenance": process.env.VERCEL_GIT_COMMIT_SHA || "maintenance",
      "Cache-Control": "no-store",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
    },
  });
}
// Certaines méthodes (OPTIONS) provoquent une erreur interne avant le rendu.
export function handleError() {}
export { maintenance as default, maintenance as handleDataRequest };
EOF
./node_modules/.bin/react-router build
# La page ne charge aucun fichier client. Tout chemin arrive sur la route 503.
mv build/client maintenance/generated-client
mkdir build/client
cd "$root"
mkdir -p .vercel
if [ -d build ]; then mv build "$work/previous-build"; fi
mv "$work/build" "$work/maintenance" .
mv "$work/.vercel/react-router-build-result.json" .vercel/
