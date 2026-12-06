# Architecture de l'interface : état et suite (constat 100)

## Fait dans ce lot

- La demande du PDF (attente, reprise, message du serveur) est sortie de
  l'éditeur dans `app/lib/pdf-download.ts`, testée seule
  (`tests/pdf-download.test.ts`).
- D'autres parties du devis sont sorties de l'éditeur pendant l'audit, chacune
  avec ses tests : marge privée (`app/domain/margin.ts`,
  `app/components/quote/Margin.tsx`), copie locale et conflits
  (`app/domain/draft-store.ts`, `app/components/quote/useDraft.ts`,
  `app/components/quote/DraftConflict.tsx`), bordereau (`app/domain/site-sheet.ts`),
  recherche dans les lignes (`app/domain/line-search.ts`).
- Les ratios de contraste des jetons de couleur sont figés par
  `tests/contrast.test.ts`.

## Reste à faire

1. Éditeur (`app/components/Editor.tsx`, environ 2 300 lignes) : sortir les
   actions (enregistrer, préparer, partager, signer, commander) dans un hook
   `useQuoteActions`, les états (verrouillé, prêt, à jour) dans une fonction
   pure testée, et les panneaux de la colonne de droite en composants.
2. Feuilles de style : `app/root.tsx` charge 16 feuilles sur toutes les pages
   de l'outil, dans un ordre où chaque couche peut écraser la précédente.
   Avant de charger les feuilles par route (`links` de chaque route), figer
   des captures de référence des écrans principaux à 390 et 1 440 px, puis
   déplacer une feuille à la fois (mood board, parrainage, activité, marques)
   en comparant les captures.
3. Regrouper dans `studio.css` et `charte.css` les règles communes répétées
   dans les couches « finition ».

Ces étapes changent la structure sans changer le comportement : à faire par
petits lots, chacun vérifié par la suite de tests et les captures.
