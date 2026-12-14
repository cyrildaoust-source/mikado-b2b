# pstack dans mikado-b2b

Copie de [backnotprop/pstack](https://github.com/backnotprop/pstack), miroir autonome de
`cursor/plugins/pstack` (auteur : Lauren Tan, « poteto », licence MIT, voir `LICENSE`).
Commit source : `dc4938dcef15a2b1417cc5457a2e3a5b1bdade37` du 14/12/2026.

## Où sont les fichiers

- `.claude/skills/<nom>/` : les 57 skills de `skills/`, copiés tels quels. C'est l'endroit
  que lit Claude Code et que remplit `npx skills add backnotprop/pstack`.
- `.claude/agents/` : les deux sous-agents `poteto-agent` et `comment-sicko`.
- `.claude/pstack/` : le README, la licence et `docs/` (guide et adaptateurs de harnais).
  Quand un skill parle de `<pstack>/docs/...`, le fichier est ici. L'adaptateur Claude Code
  est `.claude/pstack/docs/harness/claude-code.md`.

Les fichiers propres au miroir (`MIRROR.md`, `SYNC-LOG.md`, `mirror-assets/`,
`.cursor-plugin/`, `plugin.json`, `assets/`) ne sont pas copiés. L'archive complète est dans
les fichiers du projet Claude.

## À savoir avant usage

Les skills sont du texte. Aucun ne s'exécute à l'installation. Certains demandent à l'agent
de lancer des scripts ou de télécharger :

- `poteto-mode/scripts/` (`watch-pr`, `bootstrap.ts`) : lancé avec Bun, il exécute
  `bun install --frozen-lockfile` au premier appel (paquet `commander` depuis npm) et
  appelle GitHub par `gh`.
- `statechart/scripts/` : télécharge `tla2tools.jar` depuis les releases GitHub de TLA+
  (somme SHA-256 vérifiée) et, pour Lean, la chaîne d'outils Lean 4 depuis les releases
  GitHub de `leanprover/lean4`.
- `make-bot-ui` : demande d'installer Tailscale par `curl … | sudo sh`.
- `show-me-your-work/scripts/log.sh` et `poteto-mode/scripts/worktree-audit.sh` : scripts
  locaux, sans réseau.

`agents/poteto-agent.md` porte un nom de modèle Cursor (`claude-opus-5-5-xhigh-fast`) :
l'adaptateur Claude Code demande de passer `model` et `effort` à chaque appel.

TypeScript ignore les dossiers qui commencent par un point : `tsc` et `npm test` ne voient
pas les fichiers `.ts` de `.claude/`.

## Mettre à jour

Recloner `backnotprop/pstack`, recopier `skills/`, `agents/`, `docs/`, `README.md` et
`LICENSE` aux mêmes endroits, et changer le commit source ci-dessus.
