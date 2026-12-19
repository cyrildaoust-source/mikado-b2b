# Parcours de l’architecte

Le projet donne le contexte du devis. Un architecte peut parcourir librement les inspirations, puis décider où conserver chaque image. Chaque pièce est une destination possible au moment d’ajouter un produit.

## Du projet à la présentation

```mermaid
stateDiagram-v2
  [*] --> Accueil
  Accueil --> Projets
  Projets --> Projet : ouvrir un devis
  Projet --> Lecture : version figée ou verrouillée
  Projet --> Ensemble : brouillon
  Ensemble --> Piece : choisir une vignette
  Piece --> Ensemble : toutes les pièces
  Ensemble --> Catalogue : ajouter des produits
  Piece --> Catalogue : suggérer cette pièce
  Accueil --> Catalogue : ouvrir le catalogue
  Catalogue --> Catalogue : projet, rayon, recherche, filtres ou tri
  Catalogue --> Fiche : ouvrir le produit
  Catalogue --> Choix : ajouter
  Fiche --> Choix : ajouter au devis
  Choix --> Catalogue : annuler depuis la grille
  Choix --> Fiche : annuler depuis la fiche
  Choix --> Choix : changer de projet ou de finition
  Choix --> Repartir : sans pièce
  Choix --> Produits : une ou plusieurs pièces
  Repartir --> Produits : affecter à une pièce existante ou nouvelle
  Produits --> Ensemble : ouvrir le devis
  Produits --> Catalogue : continuer les achats
  Repartir --> Ensemble
  Ensemble --> Apercu
  Piece --> Apercu : projet entier
  Lecture --> Apercu
  Apercu --> Projet : fermer
  Apercu --> Partage : préparer
  Projet --> Partage : partager
  Partage --> Version : enregistrer et figer si nécessaire
  Version --> Lien : créer ou remplacer le lien
  Version --> Courriel : vérifier puis envoyer
  Courriel --> Lien : conserver le lien si envoi refusé
  Lien --> Lecture : suivre ou révoquer
```

- Une adresse de devis valide prévaut sur le dernier projet visité. Un identifiant explicite invalide, un devis inaccessible ou `devis=aucun` ne choisissent jamais un autre client par défaut.
- Un changement de projet invalide un ajout en attente. Une pièce doit appartenir au devis courant. Un choix obsolète bloque toute la répartition.
- La quantité est indiquée **par pièce**. Trois chaises pour deux pièces font six chaises. Le même identifiant de pièce ne peut compter deux fois. L’annulation retire seulement les lignes de cet ajout.
- Le groupe **À répartir** est inclus dans les quantités et les montants. Son identifiant réservé le distingue des noms de pièces saisis par le bureau. L’affectation déplace la ligne avec ses options et ses alternatives.
- À l’ouverture du brouillon et après chaque rechargement, les pièces qui contiennent des produits sont repliées. **Tout déplier** ouvre les pièces encore fermées. Quand toutes sont ouvertes, **Tout replier** les referme.
- La liste permet de modifier les quantités, les remises et les variantes. Dans le menu **Projet**, **Galerie de produits** affiche les photos des mêmes produits. **Retour à la liste** retrouve les pièces ouvertes avant la consultation. Les deux vues conservent le total du projet entier.
- **Ajouter un produit hors catalogue** place le produit dans la pièce choisie ou dans **À répartir**. Pour des rideaux sur mesure, saisir le forfait du sous-traitant dans le modèle **Rideaux**. Ne détailler le tissu et la main-d’œuvre que si ces coûts s’ajoutent au forfait. Les coûts restent internes au bureau. Le prix proposé au client se saisit séparément.
- **Ajouter une prestation** sert aux frais de l’ensemble du devis, comme un déplacement. Cocher la case d’inclusion pour les compter dans le total et les afficher sur le lien client. Pour laisser le choix de la pose au client, utiliser **Ajouter une option** sur le produit, puis **Saisir une option libre** et le modèle **Pose seule**.
- L’aperçu applique la langue et les montants client. Son ouverture ne crée aucun lien et n’envoie aucun courriel.

## Inspirations, produits et services

```mermaid
stateDiagram-v2
  [*] --> Decouvrir
  Decouvrir --> Image
  Image --> Liste : enregistrer en privé
  Image --> InspirationProjet : choisir un projet
  Liste --> Image
  InspirationProjet --> Image
  Liste --> InspirationProjet : copier ou déplacer
  InspirationProjet --> Planche : ouvrir le mood board
  Image --> Fiche : voir le produit
  Fiche --> Favoris : enregistrer sur cet appareil
  Favoris --> Fiche
  Fiche --> Comparaison
  Comparaison --> Fiche
  Fiche --> Echantillons : choisir une finition
  Echantillons --> Panier : ajouter
  Panier --> Echantillons : vérifier puis envoyer
  Echantillons --> Suivi : demandes et prêts
  Catalogue --> Detachees : ouvrir le rayon
  Detachees --> Fiche
  Detachees --> Demande : référence introuvable
  Fiche --> Demande : question sur le produit
  Demande --> Suivi : confirmer l’envoi à Mikado Pro
  Suivi --> Reponse : courriel et historique
```

Les images des listes privées sont rattachées au compte. Les images d’un projet sont disponibles dans sa planche. Enregistrer une image, comparer une référence et choisir un échantillon ne modifient jamais le devis.

**Plus** donne accès aux carnets, au parrainage et aux autres services du bureau selon ses droits. Les informations du profil, du cabinet et les préférences se trouvent dans le menu du compte. Le retour sur ces pages ramène à l’espace de travail.

## Vérifications reproductibles

- `npm test` couvre notamment les dimensions, les destinations, les tris, les traductions et les jetons de style.
- `npm run test:integration` utilise un schéma PostgreSQL de test. Le cas de répartition vérifie l’échec atomique, le calcul par pièce et la conservation des lignes ajoutées après coup.
- Après `npm run build`, `npm run test:architectes` ouvre Chromium sur des données de démonstration isolées. Les scénarios `destination`, `pieces` et `catalogue` vérifient la navigation, les pièces, les filtres et l’historique.
