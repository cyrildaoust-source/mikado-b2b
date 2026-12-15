# Suivi Mikado Deco

Le compte Mikado Deco suit les architectes sans créer de devis : accueil, accès,
activité, commandes et facturation. Il parcourt le catalogue en consultation.

## Sub-features

- `adm-accueil` : `/app` montre les devis des architectes par statut.
- `adm-acces` : `/app/utilisateurs` (« Accès ») liste les comptes avec « Nouveau lien », « Retirer l'accès ».
- `adm-activite` : `/app/activite` donne le fil d'activité et le parcours de chaque architecte.
- `adm-commandes` : `/app/commandes` range les commandes (À commander, En route, À livrer, Livrés).
- `adm-facturer` : `/app/a-facturer` liste les accords à facturer et l'export CSV.

## How to get to it (user POV)

- Menu de gauche du compte Mikado Deco : Accueil, Accès, Activité, Commandes, À facturer, Marques, Matières, Parrainage.

## Driving it with Playwright

Preconditions:

- Banc lancé, vue Mikado Deco sur `$VERIF_ADMIN`.

- **Chaque page répond.** `for p in "" utilisateurs activite commandes a-facturer marques matieres parrainage; do node $S/capture.mjs "$VERIF_ADMIN/app/$p" admin-${p:-accueil}; done`.
  Chaque ligne finit par `0 erreur(s)` ; code 0.
- **Accès.** Dans `admin-utilisateurs.aria.txt`, la ligne
  `row "Marie-Christine Vandenbroucke-de Wouters d'Oplinter demo-long@local Architecte …"`
  porte les boutons « Nouveau lien » et « Retirer l'accès ».
- **Activité après un parcours.** Après `devis-pdf-lien.md`, `/app/activite` liste
  `link "… a créé le lien client de « … » (R1)"`.
- **Commandes, À facturer.** H1 « Commandes » avec quatre liens à compteur ; H1
  « À facturer » avec « À facturer · 0 », « En attente de contresignature · 0 ».

## Gotchas

- La vue Mikado Deco de démo est l'utilisateur fictif `demo@local` (rôle admin), pas
  l'adresse de Cyril : les règles liées à `ADMIN_EMAIL` ne s'y vérifient pas.
- Sans `APP_DEMO_AS`, l'accueil admin montre aussi « Créer un devis » (la démo anonyme
  montre tout) ; en ligne, le compte Mikado Deco ne crée pas de devis.
- Commandes et À facturer restent vides sans accord client : un accord ferme ne se
  produit pas sur ce banc (voir `devis-pdf-lien.md`).
- Ne clique pas « Retirer l'accès » sur `demo-long@local` : la vue architecte perd son compte.
