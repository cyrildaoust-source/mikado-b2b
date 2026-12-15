# Skills design de jscraik/Agent-Skills

Source : <https://github.com/jscraik/Agent-Skills>, commit `29201925e182d5319920b1dc3835dda98b915feb`
(26/10/2026), licence Apache 2.0 (`LICENSE`). Installées le 14/12/2026.

Le dépôt compte 202 skills. Neuf touchent au design et à l'interface ; elles sont dans
`.claude/skills/` :

| Skill | Ce qu'elle fait |
|---|---|
| `interface-craft` | **Interface Craft de Josh Puckett** : critique de design (`design-critique.md` : noticing, écarts d'attente, « uncommon care », « less, but better », écart au standard du secteur), range et depth de concepts, storyboard d'animation, DialKit. Ses anti-patterns sont dans `SKILL.md` et `references/josh-principles.md`. |
| `baseline-ui` | Garde-fous anti-« slop » : accessibilité, animation, typo, mise en page, états vides, fenêtre d'alerte pour une action destructrice. Mode `--audit` noté sur 20. |
| `fixing-accessibility` | Noms accessibles, clavier, focus et fenêtres, formulaires, annonces, contraste. |
| `fixing-metadata` | Titres, descriptions, Open Graph, favicon, `robots`. |
| `design-system` | Jetons, typo, icônes, espacements. |
| `frontend-ui-design` | Conception d'écrans : rythme, hiérarchie, grilles, contraste (gros dossier `references/`). |
| `frontend-design` | Aiguillage vers la bonne skill d'interface ; reprend la doctrine `frontend-design` d'EveryInc. |
| `ui-ux-creative-coding` | Animation et micro-interactions, mouvement réduit. |
| `ui-visual-regression` | Lecture des écarts de captures (Playwright, Storybook, Argos). |

## Ce qui a changé par rapport à la source

- `interface-craft` n'existe plus dans le dépôt actuel : jscraik l'a fondu dans
  `ui-ux-creative-coding` (il n'en reste qu'un résumé, `folded-legacy-modes-core60.md`).
  Le texte complet vient de l'historique Git, commit
  `ace792c02ba5a9741b727056f466268b486a9bba` (06/03/2026, `frontend/ui/interface-craft/`).
  `dialkit.md` propose `npm install dialkit motion` ; rien n'est installé ici.

- Le dépôt jscraik range le texte complet de chaque skill dans
  `Infrastructure/references/deferred-skill-context/<skill>/` et ne laisse qu'un résumé dans
  `Skills/`. On a installé le texte complet (`SKILL.original.md` ou `original-SKILL.md`,
  renommé `SKILL.md`) avec ses `references/`, `assets/`, `adapters/` et `bridge/`.
- Les chemins `Infrastructure/references/…` pointent vers `references/…` de la skill. Les
  fichiers `frontend/ui/Infrastructure/references/…` (contrat d'intégration, matrice de
  routage) n'existent pas dans le dépôt source : marqués « non copié ».
- Le bloc « Decision feedback protocol » est retiré : il faisait lancer
  `python3 Skills/skill-builder/…/record_skill_feedback.py`, un script absent ici.
- Non copiés : images, icônes, `agents/openai.yaml` (Codex), et le script
  `frontend-ui-design/scripts/ui-codex`, qui lance `codex exec` avec accès réseau.

## Code exécuté

Aucune skill ne s'exécute à l'installation. Seuls scripts copiés : les quatre `.mjs` de
`ui-ux-creative-coding/scripts/` (contraste et thème depuis un fichier de jetons,
squelette de composant, lint de skill). Ils lisent et écrivent des fichiers locaux, sans
réseau. Dans le reste du dépôt jscraik (non installé) : `shadcn-ui` fait lancer
`npx shadcn@latest`, `agentation` `npx skills add`, `og-image-creator` `pip install playwright`.

## Pour Mikado Pro

Les règles de `baseline-ui` supposent Tailwind ; l'outil est en CSS simple. On applique
l'esprit : `100dvh` plutôt que `100vh`, échelle de `z-index` fixe, `tabular-nums` sur les
chiffres, etc. Le contrôle mécanique reste `npm run audit:ui` et le contrôle visuel complet.
