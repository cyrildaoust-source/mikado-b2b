# Carte de vérification de Mikado Pro

Ce dossier est la source tenue à jour pour vérifier ce que voit une architecte ou
Mikado Deco. Lis cet index avant de piloter l'outil, puis suis la fiche de la fonction.

## Préconditions de base

- Banc lancé par `.claude/skills/verify-mikado-pro/scripts/verif.sh lancer` : vue
  architecte sur `http://localhost:3201`, vue Mikado Deco sur `http://localhost:3200`,
  base `mikado_verif_<run>` neuve.
- `verif.sh docteur` répond OK sur les quatre lignes.
- Variables chargées : `eval "$(.claude/skills/verify-mikado-pro/scripts/verif.sh env)"`.
- Données de départ (`scripts/demo-donnees-longues.ts`) : architecte
  `demo-long@local` (Marie-Christine Vandenbroucke-de Wouters d'Oplinter), bureau sans
  forme juridique ni IBAN et rue sans numéro, devis 1, 2 et 3 en brouillon (le 3 est le
  plus chargé et le plus récent). Catalogue de démonstration réaliste
  (`APP_DEMO_CATALOGUE=reel`, fiches 201 et suivantes).
- Ne pilote jamais un serveur que tu n'as pas lancé.

## Conventions

- Partir d'un banc neuf pour une preuve ; un parcours modifie la base (relance
  `arreter` puis `lancer` pour revenir au départ).
- Rôles ARIA et noms accessibles français ; locale `fr-BE`.
- Le « devis ouvert » du catalogue est le dernier devis ouvert par l'architecte : ouvre
  le devis voulu avant d'aller au catalogue si le parcours en dépend.
- Une action qui calcule un mot de passe (`/connexion`, invitation) met environ une
  seconde : attends l'adresse suivante (`waitForURL`), pas `networkidle`.

## Preuve

- Capture avant et après l'action, arbre ARIA de l'état final, et une seconde lecture
  (autre page ou `psql "$DATABASE_URL"`).
- Note avec chaque preuve la fiche et l'entrée utilisées.
- Une entrée non vérifiée se signale avec la commande tentée et la précondition qui
  manque ; elle ne se déclare pas vérifiée par une autre entrée.

## Contrat d'une fiche

Titre H1, un paragraphe sur ce que voit l'utilisateur, puis quatre H2 dans cet ordre :
`Sub-features`, `How to get to it (user POV)`, `Driving it with Playwright`, `Gotchas`.
Pas de détail d'implémentation : chemins, noms accessibles, état requis, preuve.

## Fonctions

- [Ajouter au devis depuis le catalogue](./catalogue-ajout.md) : recherche, carte, fiche
  produit, fenêtre de finition, ligne dans le devis. Parcours scripté :
  `scripts/parcours/catalogue-ajout.mjs`.
- [Préparer le PDF et partager le devis](./devis-pdf-lien.md) : fiche du bureau
  exigée, version R1, lien client, page client `/d/<jeton>`.
- [Connexion et invitation](./connexion.md) : invitation, choix du mot de passe,
  `/connexion`, sur un serveur sans démo.
- [Suivi Mikado Deco](./admin-suivi.md) : accueil admin, accès, activité, commandes,
  à facturer.
