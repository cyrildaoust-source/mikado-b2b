# Évaluation des parcours Mikado Pro

La commande vérifie l’accueil et les parcours métier avec un compte architecte et un compte administrateur. Elle utilise Chromium, le français de Belgique et trois largeurs de fenêtre de 390, 820 et 1 440 pixels. Elle rend un code non nul au premier tour refusé. Après correction, la séquence repart au premier des trois tours.

## Lancer le contrôle

Utiliser Node 22 et PostgreSQL 16 ou plus récent sur la machine locale. Le compte SQL doit pouvoir créer un schéma. L’adresse de test doit viser localhost ou 127.0.0.1 sans paramètres.

```sh
npm ci
npx playwright install chromium
TEST_DATABASE_URL=postgresql://localhost/mikado_controle npm run eval:interface
```

Le script crée un schéma aléatoire, applique les migrations et charge un jeu fictif de 14 projets, 7 architectes et 34 produits. Il lance deux serveurs sur l’interface locale, les ferme et supprime le schéma dans un bloc de nettoyage. L’option `-- --built` réutilise la dernière compilation. La CI l’emploie après la construction du contrôle visuel. Les captures initiales et le rapport de chaque tour se trouvent dans `test-results/interface`.

Après les trois tours, un jeu supplémentaire de 60 projets et de 60 comptes fictifs vérifie la pagination de cinq listes, les liens directs et les interactions du devis. Les essais à 1 440 px et à 320 px couvrent clavier, pointeur, toucher et réduction des animations. Un échec arrête la commande. Cette étape se relance seule avec `npm run eval:interface -- --interactions-only`. Elle ne change ni les données de référence ni le calcul des scores.

Ces deux formats couvrent aussi les parcours suivants.

- Sur un devis, déplier puis replier toutes les pièces. Ouvrir une seule pièce par sa vignette, choisir « Galerie de produits » dans le menu « Projet », puis « Retour à la liste ». Seule la pièce sélectionnée doit rester ouverte. Après rechargement, toutes les pièces sont de nouveau repliées.
- Dans « Ma pratique », saisir une profession libre, choisir plusieurs réponses, reporter la suite, corriger une erreur et reprendre après rechargement. Le compte administrateur consulte les réponses en lecture seule.
- Dans « Carnets », ouvrir Excalidraw, tracer un rectangle et attendre la sauvegarde avec sa miniature. Après rechargement, dupliquer le rectangle au clavier sur ordinateur ou en tracer un second au doigt sur mobile. Les deux objets doivent figurer dans la seconde sauvegarde.

## Ce qui est mesuré

La densité est le nombre de mots visibles plus le nombre de commandes visibles dans la zone principale de la page, y compris sous le premier écran. Les liens, boutons, champs et en-têtes dépliables comptent chacun pour une commande. On compte le libellé et la valeur affichée des champs, sans les options non sélectionnées. La navigation commune, les contenus repliés et les textes réservés aux lecteurs d’écran sont exclus.

La référence figée dans `scripts/interface/avant.json` vient du code `a18c576216b94af2824776ca9b7297d88b742325`, avec les mêmes rôles, données métier et dimensions. Le script ne la régénère jamais. Pour étendre le périmètre, mesurer le nouvel écran sur cette version avant de modifier la référence. Conserver les clés existantes et faire relire le changement.

Un projet réel peut comporter davantage de tâches urgentes, d’alertes ou d’échéances. L’application continue à les exposer. Cette mesure décrit la quantité d’information présentée sur les scénarios testés. Pour évaluer l’effort ressenti, mesurer aussi les erreurs, le temps de réalisation et la difficulté déclarée par des utilisateurs sur les mêmes tâches.

## Seuils et parcours

Pour le devis, le rapport conserve deux mesures. À l’ouverture, les trois pièces sont visibles et repliées. Le seuil de 50 % s’applique à ce récapitulatif (`after`). « Tout déplier » affiche les sept lignes modifiables. La densité de la liste complète (`expanded`) doit rester inférieure ou égale à celle du devis de référence. La capture montre l’état initial. Les contrôles de largeur et d’accessibilité portent sur les deux états.

La commande reste à côté du titre « Produits » et conserve le focus au clavier. Elle indique « Tout déplier » tant qu’au moins une pièce reste repliée, puis « Tout replier » quand toutes les pièces sont ouvertes. Le test vérifie que le changement de libellé ne déplace pas la commande de plus d’un pixel et qu’un aller-retour restitue le contenu de chaque état.

Chaque tour comporte 45 contrôles d’écran, soit 135 sur trois tours. Chaque écran doit à la fois réduire sa densité d’au moins 50 % et obtenir au moins 9/10. Une erreur de parcours, une exception JavaScript ou une réponse locale en erreur suffit à refuser le tour. Aucune moyenne ne peut compenser une régression.

Les neuf points obligatoires vérifient chacun un aspect du parcours.

1. La page répond directement à l’adresse attendue.
2. Le rôle et ses actions autorisées sont corrects.
3. Le contenu attendu est présent, sans alerte bloquante ni tableau interactif.
4. L’action principale est accessible au pointeur et au clavier.
5. Le nombre d’éléments visibles au départ est celui prévu par le scénario.
6. La page et ses commandes tiennent dans la largeur disponible.
7. Axe ne signale aucune violation grave ou critique des règles WCAG A et AA contrôlées.
8. Le détail s’ouvre et se ferme au clavier, ou le catalogue retrouve le produit après un aller-retour.
9. La tâche métier aboutit avec les données et le compte attendus.

Le dixième point demande de diviser aussi le nombre de mots par deux. Le programme ouvre un contexte neuf par rôle, largeur et tour. Sur la page des accès, il vérifie aussi l’accessibilité avec le menu d’actions ouvert, y compris à 320 pixels de large.

Les deux comptes parcourent l’accueil, les devis, un devis de trois pièces, le compte et le parrainage. Le scénario architecte ajoute le catalogue. Le scénario administrateur ajoute l’administration, l’activité, les accès et les commandes. Dans le parcours des devis, les deux comptes passent aussi par l’annuaire des marques, une marque, un produit, une étiquette, les devis liés, un client et un statut. Un test d’intégration vérifie qu’un changement de variante met les liens à jour et qu’un autre bureau ne peut pas les consulter.

## Où les liens prennent leurs données

La migration `20261216002000_quote_catalog_links` indexe les marques, variantes et références des devis existants. Un déclencheur met cette projection à jour dans la même transaction que le devis. Les versions publiées conservent leurs données historiques. La liste et le compteur des devis liés partagent les mêmes conditions de boutique et de propriétaire. Le lien vers un client retrouve les devis portant exactement ce nom dans le périmètre autorisé. Deux clients homonymes peuvent donc apparaître ensemble.

Les fiches Shopify restent la source du catalogue. La variante est identifiée par son identifiant Shopify. Une ancienne ligne dépourvue d’identifiant utilise la référence exacte chez la même marque. Les balises de catalogue exposées sont limitées aux libellés éditoriaux reconnus dans `app/domain/relations.ts`. Un tag interne ne devient pas automatiquement public.
