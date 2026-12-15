# Provenance

Copie de `skills/animate` du dépôt `emilkowalski/skills` (licence MIT, jointe),
commit `8660acef2380863cd8a6f40febd208e4f396d0d2` du 13/12/2026. Équivalent de
`npx skills@latest add emilkowalski/skills --skill animate`, sans exécuter
l'installeur : le skill ne contient que du texte (SKILL.md, RECIPES.md), aucun
script.

Le skill renvoie à d'autres skills du même dépôt (`pick-ui-library`,
`choreograph`, `review-animations`…) qui ne sont pas copiés ici.

Dans ce dépôt, les courbes du skill sont les jetons de `app/styles/mouvement.css` :
`--mvt-courbe` (son `--ease-out`), `--mvt-glisse` (`--ease-in-out`) et
`--mvt-tiroir` (`--ease-drawer`). `tests/mouvement.test.ts` refuse ce que le
skill interdit.
