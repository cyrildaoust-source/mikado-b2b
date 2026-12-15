# pstack dans mikado-b2b

pstack de Lauren Tan (« poteto »), licence MIT (`LICENSE`). Les fichiers viennent de
`harness/pstack/claude-code/` du dépôt [cursor/plugins](https://github.com/cursor/plugins),
la version que Claude Code installe lui-même avec `/plugin install pstack@cursor-plugins`.
Elle ajoute à chaque skill le renvoi vers l'adaptateur Claude Code, que n'a pas le miroir
[backnotprop/pstack](https://github.com/backnotprop/pstack).
Commit source : `7ec19946f5c1ff5b82155f0b52f60f3c57781abe` du 14/12/2026 (plugin 0.15.51).

## Où sont les fichiers

Le dossier `.claude/` joue le rôle de `<pstack>` dont parlent les skills :

- `.claude/skills/<nom>/` : les 60 skills, que Claude Code lit dans le dépôt.
- `.claude/agents/` : les sous-agents `poteto-agent` et `comment-sicko`.
- `.claude/docs/` : le guide et l'adaptateur Claude Code (`docs/harness/claude-code.md`).
  Les skills y renvoient par des liens relatifs (`../../docs/...`).
- `.claude/README.md` : le README de pstack, auquel renvoie `poteto-help`.
- `.claude/pstack/` : licence, `plugin.json` et cette note.

Installés dans le dépôt, les skills s'appellent `/unslop`, `/poteto-mode`, etc., sans le
préfixe `pstack:` du plugin.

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

Recloner `cursor/plugins`, recopier `harness/pstack/claude-code/` aux mêmes endroits
(`skills/`, `agents/`, `docs/`, `README.md` à la racine de `.claude/`, `LICENSE` et
`plugin.json` dans `.claude/pstack/`), et changer le commit source ci-dessus.
