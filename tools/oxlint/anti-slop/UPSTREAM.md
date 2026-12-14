# Provenance

- Source : https://github.com/dmmulroy/anti-slop
- Commit copié : `63dbb09f73438e550a6991dc6d778f979ffbf183` (20/11/2026), dossier
  `skills/install-anti-slop/assets/anti-slop/`, par `.claude/skills/install-anti-slop/scripts/install.mjs`.
- Points d'entrée : `tools/oxlint/anti-slop/index.ts` (règles génériques). Le groupe Effect n'est
  pas branché : le projet ne dépend pas d'`effect`.
- Configuration : `.oxlintrc.anti-slop.json`, lancée par `npm run lint:anti-slop`. Elle reste à
  part du `.oxlintrc.json` du design system pour que les deux évoluent sans se marcher dessus.
- Écarts locaux : aucun dans les règles. `tsconfig.json` exclut `tools/oxlint` et `.claude`
  (imports en `.ts` que le projet n'autorise pas).
