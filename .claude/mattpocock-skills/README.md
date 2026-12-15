# Skills de Matt Pocock

Copiées de [mattpocock/skills](https://github.com/mattpocock/skills), commit
`665a2d04a818b88e57e5f535f958794134857c25` (14/12/2026), licence MIT (`LICENSE`).

- `improve-codebase-architecture` : cherche les modules à approfondir et rend un rapport HTML.
  Invocation manuelle seulement (`/improve-codebase-architecture`).
- `codebase-design`, `grilling`, `domain-modeling` : les trois skills qu'elle appelle.
  Sans elles, la commande s'arrête au premier appel.

Aucune n'exécute de code distant. Seul le rapport HTML charge Tailwind et Mermaid depuis
un CDN quand on l'ouvre dans le navigateur ; il s'écrit dans le dossier temporaire, pas
dans le dépôt.

Installées à la main plutôt que par `npx skills add`, qui télécharge et exécute le paquet
npm `skills`.
