# Provenance

Copie de `skills/choreograph` du dépôt `emilkowalski/skills` (licence MIT, jointe),
commit `8660acef2380863cd8a6f40febd208e4f396d0d2` du 13/12/2026. Équivalent de
`npx skills@latest add emilkowalski/skills --skill choreograph`, sans exécuter
l'installeur : le skill ne contient que du texte (SKILL.md, RECIPES.md), aucun
script.

Dans ce dépôt, `tests/mouvement.test.ts` refuse ce que le skill interdit et
qu'un script peut voir : un conteneur qui s'anime en même temps que ses
enfants, un décalage constant entre les chiffres du total, une image-clé qui
anime `transform`.
