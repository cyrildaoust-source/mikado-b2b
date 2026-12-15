# Ajouter au devis depuis le catalogue

Une architecte cherche un produit dans le catalogue, choisit une finition et l'ajoute
à une pièce du devis ouvert ; le total du devis dans la barre du catalogue change, et
la ligne apparaît dans le devis.

## Sub-features

- `cat-recherche` : la recherche filtre les cartes et se garde dans l'adresse (`?q=`).
- `cat-ajout-carte` : le bouton « Ajouter … au devis … » d'une carte ouvre la fenêtre de finition.
- `cat-finition` : la fenêtre « Finition de <produit> » choisit la finition et la pièce.
- `cat-fiche` : la fiche produit ajoute avec quantité, pièce et finition.
- `cat-total` : le total HTVA de la barre suit l'ajout.

## How to get to it (user POV)

- Menu « Catalogue », ou « Parcourir le catalogue » sur l'accueil, puis la recherche.
- Bouton « + » d'une carte (nom accessible « Ajouter <produit> au devis <projet> »).
- Clic sur la carte : fiche `/app/catalogue/<id>`, bouton « Ajouter au devis ».
- Dans un devis : « Ajouter des produits » ouvre le catalogue à côté des pièces.

## Driving it with Playwright

Preconditions:

- Banc neuf, `docteur` OK, au moins un devis brouillon (les données de départ en ont trois).

- **Parcours complet.** Lance `node .claude/skills/verify-mikado-pro/scripts/parcours/catalogue-ajout.mjs`.
  Code 0 et la dernière ligne `OK : la ligne est dans le devis <id> (page et base)`.
  Preuves : `$VERIF_PREUVES/catalogue-ajout/1-catalogue.png` à `4-devis.png`,
  `4-devis.aria.txt`, `journal.txt`.
- **Recherche.** `page.getByRole("searchbox", { name: "Rechercher" }).fill("vertigo")`.
  L'adresse devient `/app/catalogue?q=vertigo` ; trois cartes « Suspension Vertigo ».
- **Ajout depuis la carte.** `getByRole("button", { name: /^Ajouter Suspension Vertigo Ø 140 cm au devis / })`.
  Une fenêtre `getByRole("dialog", { name: "Finition de Suspension Vertigo Ø 140 cm" })`
  s'ouvre avec les finitions en boutons (`Noir` pressé, `Cuivre`, `Bronze`) et un
  bouton « Ajouter dans <pièce> ». Après le clic, la fenêtre se ferme.
- **Seconde lecture.** Le lien `getByRole("link", { name: "Ouvrir le devis" })` donne
  l'id ; sur `/app/quotes/<id>`, `getByRole("spinbutton", { name: "Quantité Suspension Vertigo Ø 140 cm - Cuivre" })`
  existe. En base : `select state from "Quote" where id=<id>` contient
  `Suspension Vertigo Ø 140 cm - Cuivre`.
- **Fiche produit.** `/app/catalogue/201` : boutons de finition (« Moss 0014 » pressé),
  `combobox "Ajouter à"`, `combobox "Emplacement"`, `spinbutton "Quantité"`, bouton
  « Ajouter au devis ».

## Gotchas

- Le clic sur « + » n'ajoute rien seul : sans la fenêtre de finition confirmée, la base
  ne change pas.
- Le devis visé est le dernier ouvert par l'architecte, pas le plus récent.
- Un id de fiche fictif (`101`) répond « Produit introuvable » avec le catalogue réaliste :
  les fiches commencent à 201.
- Le total de la barre (`.dock-total`) défile chiffre par chiffre ; ne le compare pas
  au texte de l'arbre ARIA, relis la page du devis.
- Ajouter à un devis déjà figé (R1) le repasse en modifications : le lien client ne
  montre plus la dernière version.
