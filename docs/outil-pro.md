# Outil pro (mode autonome)

L'outil pro reprend Mikado Devis hors de l'admin Shopify, pour les architectes avec qui
Mikado Deco travaille. Il garde le même moteur de devis, le même PDF et la même création
de commande provisoire. Il ajoute un catalogue visuel, des comptes personnels et un
réglage par marque.

## Ce que voit chacun

| | Mikado Deco (rôle admin) | Architecte |
|---|---|---|
| Catalogue | oui | oui, selon le réglage des marques |
| Devis | tous | les siens uniquement |
| Recherche des clients Shopify | oui | non : elle saisit les coordonnées de son client |
| Marques et accès | oui | non |
| Prix d'achat, marges | jamais affichés | jamais affichés |

## L'accueil : le tableau de bord

À la connexion et à l'activation d'une invitation, `/app` ouvre le tableau de bord du
compte (tous les devis pour Mikado Deco, les siens pour une architecte), avec « Créer un
devis » en premier et « Parcourir le catalogue » à côté. Un lien direct vers un devis
ramène à ce devis après la connexion. La liste complète des devis est sous `/app/devis`.
Dans l'admin Shopify, `/app` reste la liste des devis.

- « Bonjour » avec le prénom du compte, en grand, et une phrase sur ce qui attend.
- Pour une architecte : sa remise Mikado Deco (classe actuelle), la remise suivante et ce
  qu'il reste de chiffre à faire pour l'obtenir (voir « Classes et remises »).
- Quatre chiffres, chacun ouvre la liste filtrée : devis ouverts (brouillons et PDF
  prêts), en attente du client (avec le total HTVA), acceptés, à relancer. « À relancer »
  et le filtre du même nom suivent une seule règle (`needsFollowUp`,
  `app/domain/dashboard.ts`) : révision en cours envoyée depuis 10 jours entiers ou plus.
- À faire : validité dépassée ou proche (7 jours), devis envoyé sans réponse depuis
  10 jours, PDF prêt à envoyer, commande à vérifier.
- En attente du client : date d'envoi, validité, délai le plus long des produits retenus.
  Un devis envoyé puis modifié repasse « en préparation », comme dans la liste, avec la
  mention qu'une révision est déjà chez le client.
- Devis acceptés : commande provisoire ou confirmée, état de livraison Shopify (en
  commande, livrée en partie, livrée), délai annoncé et arrivée estimée chez Mikado Deco.

Le délai vient du métachamp produit `custom.lead_time` posé par l'importateur
(« 7-10 jours ouvrés », « 4-5 semaines », « sur demande ») : délai de la marque jusqu'à la
boutique. Le tableau de bord prend le plus long des produits retenus et compte en jours
ouvrés depuis la date de la commande confirmée (une semaine = cinq jours ouvrés). Un
produit sans délai est signalé, l'estimation est alors partielle. Lecture seule : rien
n'est écrit en base ni dans Shopify. Sans Shopify, la page s'affiche sans les délais.

## Commandes fournisseurs (Cyril, 13/12/2026)

Sur l'accueil du compte de l'équipe, le bloc « Commandes fournisseurs » lit les bons de
commande Shopify (Produits › Bons de commande) et leurs transferts, par marque :

- un bon par ligne avec son étape : Brouillon (pas encore marqué « Commandé »), Transfert à
  créer (commandé sans transfert, donc impossible à recevoir), En route, Reçu en partie
  (pièces acceptées sur pièces commandées), avec l'arrivée annoncée sur l'envoi si elle est
  saisie ;
- par marque, les pièces commandées qui restent à recevoir ;
- les dix derniers bons entièrement reçus, repliés ;
- dans « Devis acceptés et commandes », pour l'équipe : les références du projet trouvées
  sur un bon commandé (« 2/3 réf. sur un bon fournisseur (#PO12) »). C'est un repère : un bon
  peut aussi servir au stock du magasin, l'outil ne coche rien dans « Commandes ».

Lecture seule, les 100 bons les plus récents, archivés écartés. Les bons se lisent avec la
version 2026-10 de l'API Admin (`PURCHASE_API_VERSION`), le reste de l'outil reste en
2026-07. Droits : `read_inventory_purchase_orders`, `read_inventory_transfers` et
`read_inventory_shipments` (envois des transferts : quantités reçues, arrivée annoncée),
ajoutés à `shopify.app.toml` ; tant qu'ils ne sont pas accordés sur la boutique, le bloc le dit.
Code : `app/domain/supplier-orders.ts`, `app/services/supplier-orders.server.ts`,
`app/components/dashboard/SupplierOrders.tsx`.

## Classes et remises

À l'écran, une classe s'appelle un **statut** (« Votre statut », « Statut Lin », « Prochain statut », Cyril, 03/12/2026). Le code et la base gardent le mot « classe ».

Dans « Accès », Mikado Deco crée des classes (nom, remise en %, palier en € HTVA) et
peut choisir une classe pour chaque architecte. La classe d'une architecte est la plus
haute entre la classe choisie (un minimum) et celle que son chiffre ouvre : devis acceptés
(commande créée), comptés sur la marchandise que Mikado Deco facture à l'architecte au
prix pro HTVA, après sa remise de classe et hors livraison (Cyril, 02/12/2026 ; ni le
prix du client final ni les remises de l'architecte n'entrent en compte), sur les 15
derniers mois glissants (12 mois avant le 02/12/2026). Une classe à palier 0 est
ouverte dès l'inscription. La remise est affichée, pas appliquée aux prix du devis.

### Prix pro

Le prix pro est le prix public HTVA moins la remise de la classe (palier). C'est la seule
réduction du portail pro : ni promotion ni autre remise (Cyril, 26/11/2026). Un
pourcentage donne le même résultat HTVA ou TVAC. La livraison (5 % ou 3 %) et les
prestations ne prennent pas la remise.

Le sélecteur « Prix affichés » de la barre du haut (dans le menu sur téléphone) choisit le
prix des cartes du catalogue, de la fiche et du choix de finition : « Prix HTVA » (public),
« Prix pro HTVA » (architecte seul) ou « Prix TVAC » (public, TVA de 21 %). C'est un
réglage de l'appareil (cookie `prix_affiche`, l'ancien `prix_pro=1` vaut « Prix pro »). Il
ne change ni le devis, ni son PDF, ni la commande. Dans l'éditeur de devis, l'architecte
voit toujours son prix pro sous chaque ligne et dans le récapitulatif (« Marchandise au
prix pro »), jamais repris dans le PDF ni sur la page du client. Sans classe attribuée,
la page indique « Prix pro à confirmer ». Le devis montre toujours les remises que
l'architecte accorde à son client : la version « sans remises » a été retirée (Cyril,
26/11/2026). Code : `app/domain/pro.ts`, `app/services/pro-price.server.ts`,
`app/components/ProPrice.tsx`.

L'architecte ne change pas les prix du catalogue : la ligne montre le prix public, et le
serveur le rétablit à chaque enregistrement (`lockPrices`). La colonne « Remise client % »
reste à lui : c'est la remise qu'il fait à son client, s'il le veut, distincte de la
remise de palier de Mikado Deco. Ses lignes personnalisées gardent un prix libre.

Grille actuelle (décision de Cyril du 02/12/2026), posée par la migration
`20261202180000_house_account_classes` à la place de la grille de départ du 26/11/2026
restée telle quelle (Esquisse, Plan, Projet, Signature, de 10 à 16 %) : Lin 10 % dès
l'inscription, Chêne 12 % dès 20 000 €, Travertin 14 % dès 45 000 €, Laiton 17 % dès
90 000 €, Marbre 20 % dès 150 000 € HTVA sur 12 mois. Une grille déjà modifiée dans
« Accès » n'est pas touchée. Pas de plafond par marque.

Compte Mikado Studio (ex « compte boutique », renommé par Cyril le 06/12/2026) : dans « Accès », le type « Compte Mikado Studio » crée un compte
de rôle architecte qui fait ses devis comme un architecte, sans classe ni remise pro ; ses
devis contresignés passent dans « À facturer » au montant du client. Les comptes Mikado Studio forment l'équipe de Mikado Deco : chacun voit, ouvre et contresigne les devis de tous les comptes Mikado Studio, anciens membres compris ; un architecte ne voit toujours que les siens (Cyril, 06/12/2026). Mikado Studio est un nom commercial de Mikado Deco : la fiche « Mon bureau » de chaque compte porte « Mikado Studio, nom commercial de Mikado Deco » et les mentions de Mikado Deco. Un accès créé du mauvais type se corrige dans « Accès » (« Passer en compte Mikado Studio » ou « Passer en architecte ») ; un membre d'un bureau avec collègues ne devient pas compte Mikado Studio, et les devis déjà contresignés gardent leur facturation (Cyril, 05/12/2026). Le compte de
l'équipe (rôle admin) est un tableau de bord : ni catalogue, ni création de devis.

Leviers de fidélité (`loyaltyStatus`, `app/domain/dashboard.ts`) :

- Garantie de 12 mois : une classe atteinte reste acquise 12 mois après le devis accepté
  qui l'a ouverte ou confirmée, même si le chiffre glissant baisse. L'accueil donne la date
  de fin et, à 60 jours de cette date, le montant à accepter pour la garder.
- Bienvenue : le premier devis accepté dans les 60 jours qui suivent l'ouverture du compte
  compte double dans le chiffre.
- « Accès » montre la date de fin de garantie à côté de la remise actuelle.

## Le catalogue

Les fiches sont lues dans Shopify côté serveur. Rien n'est publié ni modifié.

- Toutes les fiches encodées sont visibles, **actives ou en brouillon**, gold ou non
  (décision de Cyril du 25/11/2026).
- Page « Marques » : masquer une marque entière.
- Une carte par produit, avec sa photo principale (le packshot), le nombre de finitions et
  le prix « dès ». Quand un produit a plusieurs finitions, + ou un glisser ouvre le choix
  par option (taille, couleur…), comme sur la fiche ; une finition déjà proposée pour ce
  produit du devis est barrée. La fiche montre la photo de la variante puis les photos
  d'ambiance du produit. Rien ne change dans Shopify.
- Sous-menu du catalogue (Cyril, 11/12/2026) : Marques, Sélection, puis Pièces
  détachées plus bas. Les univers n'y figurent pas, pour garder le menu léger : ce
  sont les onglets du haut du catalogue, Tout, Mobilier, Luminaires, Objets, Pièces
  détachées.
- Mobilier, Luminaires et Objets (Cyril, 11/12/2026) :
  `?univers=mobilier|luminaires|objets`. Le mobilier regroupe les catégories de
  `MOBILIER_CATEGORIES` (`app/domain/categories.ts`) : sièges, tables, meubles de
  rangement, dessertes, parasols. Les luminaires regroupent tout le groupe
  « Luminaires », accessoires et abat-jour compris. Tout le reste est un objet,
  « Autres » compris. Le menu des catégories ne montre que celles de l'univers.
- En stock (Cyril, 11/12/2026) : une case « En stock » dans les filtres
  (`stock=1`), valable partout sauf aux pièces détachées. Fiches dont le stock
  Shopify total est positif (`inventory_total:>0`, un seul lieu : le magasin). La
  carte dit « En stock » sans quantité et présente une finition qui est au magasin.
  Le stock est celui que Cyril tient en caisse et aux réceptions ; l'outil ne
  l'écrit pas.
- « Caisse de rangement » se lit d'après le titre (Cyril, 11/12/2026) : les modules
  Stacked de Muuto vont aux étagères, les caisses HAY et Vitra restent aux paniers.
- Pièces détachées (Cyril, 10/12/2026) : un rayon à part, « Pièces détachées », sous
  `/app/catalogue?rayon=pieces`, ouvert par les onglets du catalogue et par le menu. Une
  fiche y va quand l'importateur lui a posé l'étiquette `piece-de-rechange`,
  `piece-detachee` ou `rechange`. Les cas douteux restent au catalogue principal
  (« fais ce dont tu es sûr ») : table AO d'Airborne, housses Vitra et Fatboy, coussins
  Carl Hansen & Søn, abat-jour HKliving et Pols Potten, accessoires RS Barcelona,
  commode Relief de String, pieds de lampe, produits d'entretien. Règle et liste :
  `app/domain/spare-parts.ts`. Une recherche signale les fiches de l'autre rayon qui
  correspondent ; l'éditeur de devis trouve toujours les pièces, et leur fiche les
  ajoute au devis comme un autre produit. Relevé du 10/12/2026 : 735 pièces, 20 430
  fiches au catalogue.
- Recherche tolérante (PR 97 du 05/12/2026, reprise le 11/12/2026) : quand une marque est
  choisie, toutes ses fiches visibles sont lues une fois (titre, type, designer,
  étiquettes, stock ; gardées dix minutes) et la recherche se fait dans l'outil. Elle
  trouve sans accents, au pluriel, avec une faute (« pwan » trouve Pawn), par designer
  (`custom.designer`) ou en anglais (« coffee table »). Les versions d'un même modèle (une
  fiche par tissu chez Vitra) se rangent sous une carte « 7 versions » ; un clic les montre
  (`?modele=`). Rayon, univers, catégorie et « En stock » s'appliquent pareil. Un sélecteur
  « Designers » s'ajoute quand la marque en a plusieurs. Une référence que la liste ne
  connaît pas passe par la recherche Shopify. Sans marque, la recherche reste celle de
  Shopify ; un mot sans résultat est remplacé par le mot connu le plus proche, et la page
  le dit (« Rien pour « vertgo ». Résultats pour vertigo »). Code :
  `app/domain/catalog-search.ts`, `app/services/catalog-index.server.ts`.
- Une fiche archivée n'apparaît jamais. Une fiche masquée renvoie une page introuvable,
  même si on devine son adresse.
- Modèles 3D : la fiche montre les fichiers du produit (métachamp `custom.models_3d`,
  JSON `{"files": [{"format": "DWG", "url": "https://…"}], "page": "https://…"}`, posé par
  l'importateur). Sans fichier, elle renvoie vers la bibliothèque 3D de la marque
  (`app/domain/models3d.ts`) ; pour une marque réservée aux revendeurs, elle invite à
  demander le fichier à Mikado Deco. Une marque sans source vérifiée n'affiche rien.
  Cyril peut remplacer ou ajouter la bibliothèque d'une marque depuis la page Marques,
  sans déploiement.
- Page Marques (`/app/marques`, Cyril, 03/12/2026) : une carte par marque visible, avec
  sa photo, son nombre de pièces, son délai habituel, ses catalogues, sa mediabox, sa
  bibliothèque 3D et un mot de Mikado. Valeurs par défaut reprises de l'importateur
  (`app/domain/brand-page.ts` : délais de `config/lead_times.yaml`, banques d'images
  publiques du registre des marques) ; Cyril les modifie ou les retire carte par carte,
  et y masque une marque. Champ resté vide en base : valeur par défaut ; champ vidé :
  rien ne s'affiche.
- Les prix affichés sont les prix publics HTVA (prix Shopify TVAC divisé par 1,21).

## Le mood board

Depuis un devis, « Mood board » ouvre une planche par pièce, plus une planche « Tout le
projet » quand le devis a plusieurs pièces. À la première ouverture, chaque planche est
disposée toute seule : le nom de la pièce, puis les photos des produits retenus et des
options.

- À gauche : les photos des produits de la pièce (produit, alternative, option), les photos
  d'ambiance de leurs fiches Shopify et les photos ajoutées par l'architecte (JPEG, PNG
  ou WebP, réduites à 2000 px dans le navigateur, 60 par devis au plus).
- Un toucher ou un glisser pose la photo sur la planche. Glisser déplace, le coin agrandit
  (une photo garde ses proportions). Textes (titre, texte, légende), pastilles de couleur
  avec leur nom, quatre fonds. Annuler et Rétablir, flèches du clavier, Suppr.
- Enregistrement automatique, à part du devis : le mood board ne crée ni version ni PDF de
  devis.
- Exporter : PowerPoint 16:9 (une diapositive par pièce, s'ouvre dans Canva et Keynote),
  PDF (une page par pièce, ou la planche ouverte) et image PNG 3840 × 2160 de la planche
  ouverte, pour Photoshop. Les exports tournent sur le serveur ; seules les photos de
  `cdn.shopify.com` et les photos ajoutées y entrent.

### Matières

L'onglet « Matières » de la colonne de gauche propose :

- les finitions des produits du devis, quand la fiche Shopify a des pastilles d'option
  (photo de tissu, de bois, ou couleur) ;
- « Ajouter mon échantillon » : la photo d'un tissu (Dedar, Kvadrat…), d'un marbre ou d'un
  bois, posée en carré avec son nom, son éditeur et sa référence (« Kvadrat · 130 ») ;
- la bibliothèque Mikado Deco : les tissus en magasin (Kvadrat d'abord), par éditeur, avec
  une recherche par collection ou coloris. La légende reprend la collection, l'éditeur et
  le coloris ;
- des textures génériques libres de droits (Poly Haven, CC0) : bois, pierre et carrelage,
  tissus et cuirs, enduits et bétons, métal. Liste dans `app/domain/materials.ts`.

Les images d'un éditeur n'entrent dans la bibliothèque qu'avec l'accord de Cyril, partenaire
de la marque (Kvadrat, 26/11/2026).

### Bibliothèque de matières (page « Matières », Mikado Deco seul)

Cyril y dépose les photos d'échantillon fournies par l'éditeur : un dossier ou des photos,
nommées « Collection - coloris.jpg » (« Hallingdal 65 - 130.jpg »). La liste se vérifie et se
corrige avant l'envoi. Chaque photo est ramenée à 1 200 px dans le navigateur et rangée en
base (`LibraryMaterial`). Une photo déjà présente pour le même éditeur, la même collection et
le même coloris est remplacée. Une matière retirée disparaît des planches à leur prochaine
ouverture. Sur la planche, une matière de la bibliothèque s'écrit `library:<id>`.

« Importer depuis Kvadrat » : Cyril colle l'adresse d'une fiche kvadrat.dk ou son numéro de
produit. Le serveur relaie, sans le garder, le pack d'images basse résolution que la fiche
publique propose (`kvadrat-downloadcenter.azurewebsites.net/api/downloadcenter/downloadimages/<n°>`),
une requête par clic. Le navigateur ouvre l'archive (`app/domain/zip.ts`) et remplit la liste
à vérifier : collection tirée de l'adresse, coloris lu dans le nom du fichier
(`kvadratColour`). Cyril retire les photos d'ambiance et complète les coloris manquants avant
l'envoi. Un zip téléchargé à la main se dépose de la même façon. Accord de Cyril, partenaire
Kvadrat, le 26/11/2026.

## Les échantillons (11/12/2026)

Feuille de route du 11/12/2026, chantier 6 : la demande d'échantillons n'est plus un
e-mail préparé dans la messagerie, c'est une demande enregistrée et suivie.

- Dans « Ma sélection », l'architecte coche « Je veux un échantillon », choisit la remise
  (« Je passe au magasin d'Uccle » ou « À m'envoyer »), ajoute s'il veut un projet, une date
  « à recevoir avant le » et un message, puis « Demander ». Au plus 30 finitions par demande
  et 10 demandes par jour.
- Page « Échantillons » (`/app/echantillons`, sous-menu du catalogue) : ses demandes, numérotées
  ECH-0001, avec leurs étapes (demandée, prête au magasin ou envoyée, rendue), les finitions et
  le mot de Mikado Pro. Il retire une demande tant qu'elle n'est pas préparée.
- Mikado Deco voit toutes les demandes (menu « Gestion ») et les fait avancer : « Prête au
  magasin », « Envoyée », « Rendue », « Annuler la demande », avec un mot facultatif pour
  l'architecte. Un échantillon remis depuis plus de 30 jours et pas rendu est marqué « À rendre ».
- E-mails : la demande part à `MIKADO_ALERT_EMAIL` (réponse à l'architecte) ; « prête »,
  « envoyée » et « annulée » partent à l'architecte. Rien n'est écrit dans Shopify.
- La sélection elle-même reste sur l'appareil ; la demande, elle, est en base et se suit de
  partout.
- Données : tables `SampleRequest` et `SampleRequestItem` (migration
  `20261211160000_sample_requests`). Code : `app/domain/samples.ts`,
  `app/services/samples.server.ts`, `app/routes/app.echantillons.tsx`.

## Les échantillons en main (11/12/2026)

Demande de Cyril du 11/12/2026 : tenir la liste des échantillons qu'il a au magasin, d'abord
les tapis Linie Design, puis Vitra, puis Kvadrat.

- Page « Échantillons au magasin » (`/app/echantillons/magasin`, bouton « Échantillons en
  main » de la page Échantillons). Mikado Deco choisit une marque (Linie Design, Vitra et
  Kvadrat en tête) et coche ce qu'il a. La liste vient des fiches Shopify, lues sans rien y
  écrire : pour un tapis ou un tissu, une ligne par modèle et couleur, toutes tailles
  confondues (« Lucens · Acier ») ; pour le reste, une ligne par finition, groupée par option
  (« Couleur cuir · Cognac », « Piètement · Chromé »), sans les tailles, formes ni patins.
- « Ajouter à la main » : un nuancier, une liasse, une couleur absente du catalogue, avec type,
  référence et note. « Télécharger la liste (Excel) » donne la liste de la marque en CSV, avec
  « oui » devant ce qui est en main, pour la remplir au magasin.
- Tissus Vitra vendus en fiches séparées (« Fauteuil Amoebe Volo ») : une ligne par tissu et
  couleur (« Tissu Volo · Orange »), type « Carte de tissu ». La fiche de tout modèle de ce
  tissu dit alors que la couleur est au magasin. « Tout cocher » coche ce que la recherche
  affiche.
- 12/12/2026, Cyril : « j'ai tous les échantillons tissus de chez Vitra et tous ceux de
  Fermob/Vlaemynck ». À la première ouverture de la page par Mikado Deco, toutes les cartes de
  tissu Vitra et toute la liste Fermob sont cochées, une seule fois (journal
  `samples.stock.preset`) ; ensuite la liste se corrige à la main.
- L'architecte voit la même page en lecture, par marque, avec une recherche. Sur la fiche du
  catalogue, « Échantillon au magasin d'Uccle » s'affiche quand la finition choisie est en main.
- Données : table `SampleStock` (migration `20261211200000_sample_stock`). Code :
  `app/domain/sample-stock.ts`, `app/services/sample-stock.server.ts`,
  `app/routes/app.echantillons_.magasin.tsx`, `app/routes/app.echantillons_.magasin_.csv.tsx`.

## La visite au showroom (11/12/2026)

Feuille de route du 11/12/2026, chantier 7 : l'architecte vient au magasin d'Uccle avec son
client, et les produits de son devis sont sortis avant son arrivée.

- Entrée « Showroom » du menu, et « Visite au showroom » dans « Autres actions » d'un devis
  (`/app/showroom?devis=<id>`). L'architecte choisit le devis à préparer (ou une simple visite),
  un jour (de demain à trois mois), le matin ou l'après-midi, le nombre de personnes et un
  message. Cinq visites prévues au plus.
- Les produits retenus de la dernière version enregistrée du devis (lots dépliés, options
  cochées) sont figés avec la demande : marque, pièce, finition, référence, photo.
- Aucun horaire n'est inventé : Mikado Deco (menu « Gestion », « Visites ») confirme l'heure,
  ou propose un autre jour avec un message. Une visite confirmée se note « faite » ou
  s'annule. L'architecte annule la sienne tant qu'elle n'a pas eu lieu.
- E-mails : la demande à `MIKADO_ALERT_EMAIL` avec la liste des produits ; la confirmation
  (jour, heure, adresse), l'autre jour proposé et l'annulation à l'architecte.
- Données : table `ShowroomVisit` (migration `20261211180000_showroom_visits`). Code :
  `app/domain/showroom.ts`, `app/services/showroom.server.ts`, `app/routes/app.showroom.tsx`.

## Les carnets

Un carnet de notes libre, façon carnet papier (Cyril, 10/12/2026) : des pages où l'on écrit,
dessine au doigt ou à l'Apple Pencil, pose des photos et les annote. Il remplace le carnet par
devis du matin, jugé trop proche d'une simple ligne de texte. Un carnet naît **sans projet** :
beaucoup de projets n'aboutissent pas, la note prise à la volée reste. Il se rattache plus tard
à un devis (projet et client), ou jamais. L'IA (notes vers mood board et devis) est repoussée
par Cyril.

- Entrée « Carnets » du menu (comptes qui font des devis). Filtres : tous, sans projet,
  rattachés ; recherche sur le titre, le projet et le client. Chaque carte montre la première
  page.
- Depuis un devis, « Carnet » ouvre les carnets de ce projet : « Nouveau carnet » en crée un
  déjà rattaché, « Rattacher un carnet » y range une note prise avant.
- Outils : sélection (déplacer, agrandir une photo, élargir un texte, retirer), stylo (quatre
  encres, trois épaisseurs, pression du stylet), surligneur, gomme (efface un trait entier),
  texte, photo (appareil ou galerie, réduite à 2 000 px avant l'envoi). Papier par page :
  blanc, lignes, quadrillé, points. Zoom de 100 à 250 %. Annuler et rétablir (aussi au
  clavier).
- Doigt et stylet : au départ le doigt dessine (deux doigts font défiler). Au premier trait
  au stylet, le doigt passe au défilement, comme dans GoodNotes ; le bouton « Doigt » change
  ce réglage, gardé sur l'appareil.
- Une photo d'un carnet rattaché se verse au mood board du projet. Les documents (PDF, plans,
  devis d'artisans) se joignent au carnet, 4 Mo au plus par fichier.
- Enregistrement page par page, peu après le dernier trait. Hors réseau, la page reste sur
  l'appareil et part au retour de la connexion. Deux appareils ne s'écrasent pas : la page
  porte une version, et le second est invité à recharger.
- Qui voit un carnet : son auteur (l'équipe Mikado Studio entre elle, comme pour les devis),
  et qui voit le devis rattaché. Le compte Mikado Deco ne lit pas une note libre d'un
  architecte. Rien n'entre dans le devis, son PDF ni la page du client. Fermé en mode
  présentation.
- Un devis supprimé pour de bon laisse ses carnets, sans projet.
- Reprise : les notes de l'ancien carnet d'un devis (`ProjectNote`) sont recopiées une fois
  dans un carnet rattaché à ce devis (date et pièce en tête, texte, photos, documents joints),
  à la première ouverture des carnets. Les anciennes lignes restent en base, intactes.
- Données : tables `Notebook`, `NotebookPage` (contenu JSON, `app/domain/carnet.ts`),
  `NotebookFile`. Code : `app/services/carnets.server.ts`, `app/components/carnet/`.
  Traits : `perfect-freehand` (MIT).

## Vérification du devis

Un devis ouvert depuis quelque temps peut ne plus suivre le catalogue : un prix a bougé, une
finition a été retirée. À l'ouverture d'un devis modifiable, l'éditeur relit le prix de chaque
article (`/app/quotes/<id>/verification`, `catalogueSnapshot` dans
`app/services/price-source.server.ts`). S'il y a quelque chose à décider, un bandeau le dit au-dessus
du devis, avec l'effet sur le total HTVA. « Vérifier le devis » ouvre la fenêtre (aussi dans
« Autres actions »). Origine : audit d'OSC Pro de Vitra, Cyril, 10/12/2026. L'écart de prix entre
finitions n'en fait pas partie : le choix de finition l'affiche déjà.

- Trois chiffres : articles à jour, prix modifiés, articles plus au catalogue (variante supprimée ou
  fiche archivée ; une fiche en brouillon reste au catalogue pro). À côté, le total HTVA avant et
  après, qui suit les choix du vendeur.
- Prix modifié : ancien et nouveau prix unitaire HTVA, écart de la ligne. Pour une hausse sur un
  article retenu, le vendeur peut garder le prix annoncé au client : la ligne prend le nouveau prix
  et une remise client qui ramène son total à celui d'avant (au centime près, jamais au-dessus). Une
  alternative ou une option non cochée est signalée « Hors total ».
- Plus au catalogue : retirer l'article, décider plus tard, ou « Proposer un remplaçant », qui ouvre
  le catalogue en mode alternative sur ce produit. Tant qu'il reste, « Préparer le PDF » le refuse,
  comme avant.
- « Appliquer au devis » modifie le brouillon en un geste, et « Annuler » le rétablit. Une révision
  déjà envoyée ne change pas : le prochain PDF en fait une nouvelle.
- Lecture seule côté serveur : rien n'est écrit dans Shopify. Un prix saisi à la main par Mikado Deco
  reste ; seul son prix source suit. Les lignes libres ne sont pas jugées. Calcul :
  `app/domain/quote-check.ts`, tests `tests/quote-check.test.ts`.

## Les présentations PDF (Cyril, 10/12/2026)

« Présentations », à côté de « Carnet » dans l'en-tête du devis, prépare trois documents
depuis la dernière version enregistrée du même devis. L'écart de prix entre finitions n'en
fait pas partie (écarté par Cyril).

| Modèle | Format | Contenu |
|---|---|---|
| Présentation inspiration | A4 paysage | couverture (première planche du mood board, sinon photos des produits), une partie par pièce avec ses planches et les produits retenus en photo, budget du projet |
| Devis commercial | A4 portrait | le devis habituel, avec couverture et mise en page au choix |
| Fiche de commande fournisseur | A4 portrait | articles retenus par marque ou par pièce, lots dépliés, références, finitions, quantités, dimensions, case « Reçu » ; aucun prix |

Réglages, selon le modèle : page de couverture, planches du mood board, photos (sans,
petites, grandes), descriptions Shopify (texte seul, coupé au mot), références, alternatives
et options non retenues, sous-totaux par pièce, détail des prix (par produit, par pièce,
total seul, sans prix), classement par marque ou par pièce. Les réglages sont gardés sur
l'appareil (`localStorage`), par modèle. « Aperçu » ouvre le PDF dans un nouvel onglet,
« Télécharger » l'enregistre.

- Rien n'est conservé en base. Le devis commercial aux réglages d'origine est le PDF figé
  de la révision, celui de la page client ; avec d'autres réglages, il est préparé à la
  demande sur les mêmes montants. Il demande une révision figée. Une révision acceptée garde
  sa page d'acceptation en tête.
- L'inspiration et la fiche fournisseur se préparent aussi sur une version non figée
  (« Version de travail »). Seuls les produits retenus y figurent.
- Adresse : `GET /app/quotes/<id>/documents?modele=inspiration|commercial|fournisseur&version=<v>`
  et les réglages qui diffèrent du défaut (`apercu=1` pour l'ouvrir dans l'onglet). Chaque
  préparation laisse la trace `project.document` dans le journal d'audit.
- Code : `app/domain/documents.ts` (modèles, réglages, articles), `app/components/documents/`,
  `app/services/documents.server.ts` (rendu Chromium, couverture sans marge fusionnée par
  pdf-lib), `app/styles/presentations.css` (PDF) et `presentations-ecran.css` (fenêtre).

## Les accès

Pas d'envoi d'e-mail : Mikado Deco crée l'accès dans « Accès » et transmet lui-même le
lien d'invitation (usage unique, 7 jours). L'architecte y choisit son mot de passe.
« Retirer l'accès » coupe la connexion et conserve ses devis.

**Mot de passe oublié (Cyril, 04/12/2026).** Le lien « Mot de passe oublié ? » de la page
de connexion mène à `/mot-de-passe-oublie`. La personne saisit son e-mail ; si un accès
actif existe à cette adresse, Resend y envoie un lien vers `/nouveau-mot-de-passe/<jeton>`.
Le lien vaut une heure et sert une seule fois ; seule l'empreinte du jeton est gardée
(table `PasswordReset`). L'écran répond la même chose que l'adresse ait un compte ou non,
et met au moins 1,5 seconde à répondre, pour que la durée ne trahisse pas un envoi. Le
nouveau mot de passe enregistré ouvre la session, ferme les autres liens du compte et lève
un éventuel verrou de connexion. Trois demandes par adresse et dix par adresse IP en
15 minutes, puis plus rien ne part pendant 15 minutes.

Premier accès admin, sur le serveur :

```sh
npm run user:invite -- --email cyril@exemple.be --name "Cyril" --role admin
```

**Un seul administrateur (Cyril, 03/12/2026).** Seule l'adresse `ADMIN_EMAIL`, à défaut
`BOOTSTRAP_ADMIN_EMAIL`, ouvre l'interface Mikado Deco. La règle est vérifiée sur le
serveur, à chaque requête (`currentUser`), à la connexion, sur les liens d'invitation et
pour les routes `/internal/*` ouvertes par session. Tout autre compte administrateur est
refusé, désactivé à la connexion de Cyril et à l'ouverture de « Accès », et ne peut être ni
rouvert ni recevoir de lien. L'écran « Accès » ne crée plus que des architectes et des
comptes Mikado Studio ; le script refuse `--role admin` pour une autre adresse. En production
sans aucune de ces deux variables, personne n'est administrateur.

**Compte architecte de Mikado Deco (Cyril, 12/12/2026).** « Le compte Mikado doit être un
compte architecte comme les autres, comme ça je peux voir exactement ce qu'il y a. » Dans le
menu du compte, « Ouvrir le compte architecte » fait passer l'administrateur sur un accès
architecte ordinaire, à son adresse suivie de `+architecte` (`architectEmailOf`), créé à la
première fois : ni compte Mikado Studio, ni droit d'administration, mêmes pages, mêmes prix,
même classe, même parrainage qu'une architecte. Seule différence à l'écran : « Revenir à
l'administration » dans le menu du compte. La session garde l'administrateur derrière
(`/app/changer-de-vue`) ; s'il est désactivé ou déconnecté partout, la session architecte
tombe aussi. Les e-mails de ce compte partent à l'adresse `+architecte`.

### Mon bureau (Cyril, 03/12/2026)

« Mon bureau » est un onglet de « Mon compte » (ex « Mon cabinet »). La personne qui
crée le bureau remplit sa fiche : nom du bureau, adresse, numéro d'entreprise,
téléphone, e-mail, site et logo (PNG, JPEG ou WebP, 1 Mo au plus ; le type est lu dans
le fichier, pas dans son nom). Mikado Deco ouvre la fiche d'un architecte
par « Fiche bureau » dans « Accès ».

**Mentions légales** (Cyril, 02/12 et 04/12/2026, `app/domain/firm-legal.ts`). Une
proposition ne se fige au nom du bureau que si la fiche porte :

| Champ | Requis | Pourquoi |
| --- | --- | --- |
| Nom du bureau | oui pour une société ; facultatif pour un indépendant, qui signe alors de son prénom et de son nom (Cyril, 05/12/2026) | dénomination (CSA art. 2:20) ; un indépendant avec un nom commercial ajoute « Titulaire : Prénom Nom » |
| Forme juridique (SRL, SA…, ou « Indépendant, personne physique ») | oui | CSA art. 2:20 ; imprimée après le nom : « Atelier A SRL » |
| Numéro d'entreprise | oui | CDE art. III.25 |
| Tribunal de l'entreprise (RPM) | non, champ retiré (Cyril, 05/12/2026) | CSA art. 2:20 ; une valeur saisie avant reste imprimée « RPM Bruxelles » |
| Adresse du siège : rue et numéro, boîte, code postal, commune, pays | oui (boîte facultative) | siège ou domicile, CDE art. III.25 |
| N° à l'Ordre des architectes | non | imprimé s'il est rempli |
| IBAN, BIC | non | imprimés s'ils sont remplis, contrôlés (ISO 13616) ; Cyril ne veut pas les exiger |

**Adresse en champs** (Cyril, 04/12/2026). L'adresse du bureau et celles du client
du devis se saisissent en champs : rue et numéro, boîte, code postal, commune, pays
(Belgique par défaut). Un code postal belge remplit sa commune, ou en propose la liste
quand il en couvre plusieurs (liste bpost, `app/data/postcodes-be.json`, sans Google) ;
un code inconnu est signalé, et refusé pour le bureau, comme une rue sans numéro. Une
fiche d'avant (adresse en un bloc, ou lue à l'inscription) est découpée à l'affichage et
enregistrée en champs à la sauvegarde ; `address` garde la forme imprimée.

Les mentions (RPM, IBAN et BIC, Ordre) s'impriment sous le numéro d'entreprise, dans le
pied du PDF et de la proposition en ligne. Une fiche d'avant le 04/12/2026 doit choisir
sa forme juridique avant le prochain PDF : « Préparer le PDF » ouvre la fiche sur ce champ.

**Équipe.** Un bureau a plusieurs architectes au même numéro d'entreprise. La personne
qui l'a créé invite ses collègues (prénom, nom, e-mail) depuis « Mon bureau » : le compte
est créé tout de suite, relié au bureau (`User.officeId` = identifiant de cette
personne), et le collègue reçoit un lien pour choisir son mot de passe, valable 7 jours.
Le lien s'affiche aussi à l'écran, à copier si l'e-mail ne part pas ; Mikado Deco reçoit
une alerte. 25 collègues au plus, 10 invitations par jour. « Nouveau lien » tant que le
mot de passe manque ; « Retirer » coupe l'accès, les devis restent. Un collègue voit la
fiche en lecture seule.

Ce que partage le bureau : la fiche et le logo (les devis de chacun portent le nom du
bureau), et le statut. Le chiffre de tous les collègues sur 12 mois fait le statut de
chacun ; la classe choisie par Mikado Deco et l'ancienneté sont celles de la personne
qui a créé le bureau. Chacun garde ses devis, ses clients et son lien de parrainage.

**Bureau ou parrainage.** Même numéro d'entreprise : même bureau, sans commission. Une
demande d'accès à un numéro qui a déjà un bureau attend Mikado Deco (« ce numéro a déjà
un bureau ») ; en l'acceptant, le compte rejoint ce bureau, sans parrain ni fiche à lui.
Une autre structure, à un autre numéro, vient par le parrainage.

**Numéro sans TVA active.** Un architecte indépendant peut avoir un numéro d'entreprise
sans TVA active (franchise). Le registre européen le donne alors inactif : depuis le
13/12/2026 (choix de Cyril), l'accès s'ouvre tout de suite, comme quand le registre ne
répond pas, avec une note dans l'e-mail à Mikado Deco. Le bureau reste « à vérifier »
(pas d'envoi ni de commande avant confirmation), et Mikado Deco retire l'accès s'il le
faut. Seule une demande au numéro d'un bureau existant attend encore. La fiche porte
`vatActive = false` et le PDF écrit « N° d'entreprise » au lieu de « TVA ». Mikado Deco change ce drapeau dans la fiche ouverte
depuis « Accès » (case « TVA active »). Le devis au client affiche toujours la TVA à
21 % : le calcul ne change pas.

Code : `app/services/office.server.ts`, `app/components/account/OfficeTeam.tsx`,
`app/routes/app.cabinet.tsx`, migration `20261203180000_shared_office`.

### Profession et pratique (Cyril, 13/12/2026)

L'inscription demande en plus la profession (« Vous êtes » : architecte, architecte
d'intérieur, décorateur, ou autre à préciser), le téléphone (devenu obligatoire) et, si
la personne le veut, son site ou son Instagram. L'adresse n'est pas demandée : le
registre de TVA la donne. Un compte Instagram ne devient pas le site imprimé sur les
propositions.

Au premier accès (lien d'invitation), un architecte arrive sur le questionnaire
« Parlez-nous de votre pratique » : équipe, types de projets, projets par an, budget
moyen, régions, styles, marques prescrites, ce qui l'intéresse, comment il nous a
connus, Instagram, un mot libre. Tout est facultatif sauf la profession ; « Plus tard »
le remet à plus tard. Tant qu'il n'est ni rempli ni remis, l'accueil le rappelle. Il se
modifie dans Mon compte, onglet « Ma pratique » (`/app/pratique`).

L'équipe voit la profession dans « Accès » et dans les demandes en attente, et toutes les
réponses par le lien « Pratique » d'un compte (`/app/pratique?compte=`), en lecture
seule. Les réponses sont propres à chaque personne, même dans un bureau partagé, et
effacées avec le compte.

Code : `app/domain/practice.ts` (questions), `app/services/practice.server.ts`,
`app/routes/app.pratique.tsx`, migration `20261213100000_practice_profile`.

### Proposition en ligne

Une fois le PDF prêt, « Créer le lien » (bloc « Proposition en ligne », sous
l'en-tête du devis) donne une adresse privée `/d/…` à
envoyer au client. Le lien montre la révision figée : mêmes prix, alternatives
et options, au nom du bureau de l'architecte (ou de Mikado Deco pour ses propres
devis). Il vaut jusqu'à la fin du jour de validité, et un mois au plus après
l'émission. Un seul lien est actif par devis : « Remplacer le lien » retire
l'ancien, « Retirer le lien » le ferme. La base ne garde que l'empreinte SHA-256
du jeton, d'où un lien affiché une seule fois. Le serveur n'envoie à la page qu'une liste blanche de champs
(`app/domain/client-quote.ts`) : ni identifiants Shopify, ni prix source du
catalogue, ni référence interne, adresses, e-mail ou TVA du client. La page n'est pas indexée et ne
transmet pas son adresse aux sites tiers. Elle est faite pour le téléphone : le
client compare les alternatives, coche les options et voit le total suivre
(livraison recalculée sur la marchandise retenue), puis télécharge le PDF. Sur un
écran large, la page passe sur deux colonnes, le total restant visible à droite. Le devis d'un architecte ne peut être
figé que si « Mon bureau » porte ses mentions requises (voir « Mon bureau ») ; il n'affiche alors
ni les coordonnées ni les conditions générales de Mikado Deco.

### Acceptation, contresignature et facturation

Le client accepte en ligne : prénom, nom, case d'engagement, puis « Accepter le
devis avec obligation de paiement ». Rien n'est encore enregistré : un lien de
confirmation part à l'adresse e-mail du client inscrite sur la proposition
(constat 23, Cyril, 06/12/2026). Il vaut 24 heures (moins si la proposition expire
avant), sert une seule fois et ouvre une page où le client appuie sur « Confirmer
mon accord ». Sans adresse du client sur la proposition, l'accord ferme en ligne
n'est pas proposé : ajoutez-la et publiez une nouvelle version. Une personne qui a
reçu le lien de la proposition sans avoir accès à cette boîte ne peut donc ni
engager le client ni bloquer son accord. Cinq envois au plus par heure et par lien.
À la confirmation, le serveur recalcule les totaux à partir de
ses choix, enregistre l'heure, l'adresse IP, le navigateur et l'adresse confirmée, et passe le devis à
« Accepté par le client ». La première acceptation l'emporte ; la page devient
ensuite une simple lecture. L'architecte (ou Mikado Deco sur ses propres devis)
contresigne dans les 48 heures depuis le devis : nom, case de confirmation,
« Contresigner ». Les montants à facturer à l'architecte sont alors figés (prix
public, remise de classe, prix pro, livraison). « Rouvrir pour réviser » remet le
devis en brouillon et ferme le lien. Sans contresignature après 48 heures, rien
n'est facturé : un rappel part une seule fois à l'architecte et une alerte à
Mikado Deco. La contresignature reste possible après 48 heures : le délai
déclenche un rappel, pas un blocage (Cyril, 27/11/2026). Chaque rappel
(architecte, Mikado Deco) est marqué envoyé seulement quand Resend l'a accepté ;
un envoi en échec repart au passage suivant sans renvoyer l'autre (table
`DecisionReminder`, clé d'idempotence Resend). La page « À facturer » (Mikado Deco seul) liste les devis
contresignés, ceux en attente et ceux facturés depuis 30 jours ; le montant
facturé à l'architecte suit la règle d'arrondi de l'écran : prix pro arrondi
ligne par ligne puis additionné, livraison (3 % ou 5 %) sur cette marchandise
remisée, prestations exclues, TVA par taux ; « Facturé »
enregistre l'échéance. La commande Shopify et le brouillon Odoo viendront après
un essai validé par Cyril.

### Éditeur de devis, retours du 03/12/2026 (soir)

- Le total ne flotte plus en bas de l'écran : il prend place dans une carte « Total du
  devis » à côté des pièces (HTVA, TVAC, prix pro).
- « Préparer le PDF » / « Télécharger le PDF » est en bleu Mikado ; « Nouveau devis »
  reste noir dans la barre du haut.
- « Compléter les photos Shopify » (reprend dans Shopify la photo des lignes qui n'en ont
  pas) n'apparaît plus que pour Mikado Deco.
- Fiche « Mon bureau » incomplète : « Préparer le PDF » mène directement à « Mon bureau »
  (`?retour=/app/quotes/<id>`), curseur sur le premier champ manquant. Une fois la fiche
  enregistrée et complète, retour au devis avec l'aperçu du PDF ouvert (`?pdf=1`). Seul
  un chemin de devis est suivi (`quoteReturn`).

### Commande directe (Cyril, 03/12/2026)

L'architecte peut commander lui-même, sans faire signer son client. Une fois le PDF
prêt, le bloc « Commande directe » s'affiche sous « Proposition en ligne », avec le
montant que Mikado Deco facturera au prix pro HTVA. « Commander » ouvre le détail
(marchandise au prix pro et statut, livraison, TVA, TVAC), le prénom et le nom en deux
champs, une remarque facultative pour Mikado Deco et les deux cases du client :
conditions générales de vente, commande ferme. « Confirmer la commande » :

- commande la révision figée telle qu'elle est composée (alternatives retenues, options
  cochées) ;
- crée une décision `direct` déjà contresignée (`status = signed`) : prénom et nom sont
  ceux de l'architecte, le montant facturé est figé comme à une contresignature ;
- retire le lien client : le client ne peut plus accepter par-dessus ;
- envoie une alerte à Mikado Deco et place la ligne dans « À facturer » (« commande
  directe de … ») ; parrainage, crédit et statut suivent la même règle qu'un devis
  contresigné.

Réservé à l'architecte propriétaire du devis : ni Mikado Deco ni un compte Mikado Studio. Le
devis affiche « Commandé directement » ; le PDF téléchargé porte une page « Commande
directe » (montant au prix pro, cases cochées, heure) et finit par `-commande.pdf`. Une
commande directe ne se rouvre pas depuis l'outil. Code : `orderDirect` et
`directOrderPreview` (`app/services/decision.server.ts`),
`app/components/quote/DirectOrderPanel.tsx`, migration `20261203170000_direct_order`.

**Acompte demandé à l'architecte.** Mikado Deco facture toujours 40 % à la commande de
l'architecte et 60 % avant livraison (Cyril, 05/12/2026) ; l'architecte ne le choisit pas.
La section « Paiement et livraison » du devis le dit, et un nouveau devis propose par défaut
le même acompte de 40 % au client de l'architecte, qu'il peut changer. Le montant s'affiche
dans le détail de la commande directe et sous chaque ligne de « À facturer ».
`PRO_SMALL_PROJECT_MAX_EUR` rétablit l'acompte de 30 % sous ce plafond HTVA (règle du
04/12/2026, retirée le 05/12/2026). Code : `app/domain/pro-deposit.ts`.

**Recherche d'adresse.** Les champs d'adresse (client du devis, livraison et facturation,
Mon bureau) proposent les adresses de Google Places dès trois caractères (Cyril,
04/12/2026). Choisir une suggestion remplit rue et numéro, code postal, ville et pays ; la
saisie libre reste possible. La clé `GOOGLE_MAPS_API_KEY` reste sur le serveur
(`app/routes/app.adresses.tsx`, `app/services/places.server.ts`) ; sans elle, les champs
restent simples.

### Retours d'usage du 03/12/2026

- Prestations : saisie libre, aux prix de l'architecte. Le bouton « Depuis le catalogue »
  est retiré.
- Client du devis : l'adresse de livraison se saisit d'abord ; « Facturation identique à
  la livraison » est cochée par défaut, l'adresse de facturation ne s'ouvre qu'en la
  décochant. Un architecte ne voit plus « Rechercher un client Shopify » ; ses
  coordonnées restent dans le devis, aucune fiche client Shopify n'est créée.
- Modalités de paiement : pour un architecte, elles valent entre lui et son client.
  Mikado Deco lui facture selon ses propres conditions.

### Livraison souhaitée (Cyril, 05/12/2026)

Le champ de date du devis s'appelle « Livraison souhaitée » (éditeur, page client, PDF,
note de la commande Shopify) : c'est la date du client.

### Livraison estimée (Cyril, 11/12/2026)

Au-dessus de « Livraison souhaitée », l'éditeur montre la « Livraison estimée » : le délai
le plus long des produits du catalogue retenus, compté en jours ouvrés depuis aujourd'hui
(« entre le 22 janvier et le 5 février 2027 »). Elle se recalcule à chaque choix de
produit. « Sur demande » l'emporte : la date est « à confirmer ». Le texte dit quelle
marque fixe la date, si son délai est publié ou estimé, et combien de produits n'ont pas
de délai connu. La page client montre la même date, sans nom de marque. Le PDF ne la
porte pas encore. Calcul : `app/domain/lead-time.ts` (`deliveryEstimate`,
`quoteDelivery`).

### Validité d'un mois (Cyril, 05/12/2026)

Un devis vaut un mois, sans choix possible : les prix des marques changent. Le serveur
recalcule la date à chaque enregistrement (`validityFrom`, même jour le mois suivant,
heure de Bruxelles), donc une version PDF vaut un mois à partir de sa préparation.
Au-delà, on prépare une nouvelle version.

## Parrainage

Page « Parrainage » (`/app/parrainage`), pour chaque compte. Une architecte y trouve son
lien personnel (`/parrainage/<code>`, code de 8 caractères créé à la première visite),
avec « Copier le lien », un e-mail et un message WhatsApp déjà rédigés. Le cabinet qui
ouvre le lien laisse une demande d'accès (nom, cabinet, e-mail, téléphone, message) ;
Mikado Deco reçoit une alerte et, dans « Parrainage », crée l'accès en un clic ou écarte
la demande. Le compte créé reste relié à son parrain (`User.referredById`).

- Commission : 2 % de la marchandise HTVA facturée au filleul (prix pro, hors livraison
  et prestations, champ `merchandisePro` figé à la contresignature), sur chaque devis
  contresigné dans les 12 mois qui suivent son arrivée. « À venir » une fois contresigné,
  « acquise » une fois facturé. La page l'affiche ; le versement se règle à part.
- Chaque filleul a sa frise : demande reçue, accès créé, compte ouvert, premier devis
  signé. Un simulateur montre ce que rapporteraient 1 à 10 cabinets sur un an.
- Mikado Deco voit les demandes, chaque parrain et ses filleuls, ouvre la page d'une
  architecte (« Voir sa page ») et peut relier à la main un compte existant à un parrain
  (sans boucle ; les 12 mois partent alors de l'ouverture du compte).
- Limites de la page publique : 5 demandes par heure depuis une même adresse, une
  demande ouverte par e-mail, aucune pour une adresse qui a déjà un accès, un champ piège
  contre les robots. Un lien d'un accès retiré ne mène plus à rien.

Code : `app/domain/referral.ts`, `app/services/referral.server.ts`,
`app/routes/app.parrainage.tsx`, `app/routes/parrainage.$code.tsx`. Taux et durée sont
deux constantes (`REFERRAL_RATE`, `REFERRAL_MONTHS`).

## Suivi d'activité (Mikado Deco seul)

Page « Activité » (`/app/activite`), demandée par Cyril le 02/12/2026 pour le lancement
de janvier : quand chaque architecte se connecte, combien de temps elle reste, ce qu'elle
fait et où elle s'arrête. L'équipe Mikado Deco et la démonstration ne sont pas suivies.

- Vue d'ensemble, sur 30 jours : architectes venues, visites, temps passé, devis. Le
  parcours compte combien d'architectes ont franchi chaque étape (accès créé, compte
  ouvert, catalogue parcouru, devis créé, produit ajouté, PDF figé, lien envoyé, lien
  ouvert par le client, accepté, contresigné) ; la chute entre deux barres montre où
  elles s'arrêtent. Une ligne par architecte : dernière visite, visites, temps, étapes,
  étape suivante et depuis quand, signaux (accès jamais ouvert, aucune visite depuis
  7 jours, échecs de connexion, pages d'erreur, devis restés vides).
- Fiche d'une architecte (`/app/activite/<id>`) : parcours daté, pages les plus
  ouvertes, 40 dernières visites (durée, appareil, suite des pages, page quittée),
  incidents.

Enregistrement : l'onglet d'une architecte envoie à `/suivi` chaque page ouverte, puis un
signal par minute tant qu'il est visible. 30 minutes sans signal ouvrent une nouvelle
visite. Tables `ProVisit` et `ProEvent` ; connexions, échecs de connexion et ouverture du
compte sont notés par `auth.server.ts`. Les étapes des devis sont lues dans les tables
existantes (devis, révisions, liens, décisions) : rien de plus n'est stocké pour elles.
Ni adresse IP, ni paramètres d'adresse, ni contenu saisi. Le suivi est effacé après
12 mois par la tâche quotidienne `/internal/decisions`, et avec le compte.

RGPD : la page publique `/conditions` décrit le suivi (données, finalité, durée, droits,
contact) ; l'invitation et la connexion y renvoient. Texte à faire relire par Cyril.
Code : `app/domain/activity.ts`, `app/services/activity.server.ts`,
`app/routes/app.activite.tsx`, `app/routes/app.activite_.$id.tsx`, `app/routes/suivi.tsx`.

## Retours terrain : étude de marché du 14/12/2026

Quatre ajouts demandés par Cyril le 14/12/2026 à partir de l'étude de marché Mikado Pro.

### Devis perdu et son motif

Archiver un devis qui n'a jamais été envoyé ouvre un choix de motif : prix trouvé moins
cher, client qui a acheté lui-même, facturation par l'architecte qui ne convenait pas,
délai, marque absente du catalogue, projet abandonné, autre raison, avec une note
facultative. « Simple rangement » archive sans motif, et le devis n'est pas compté. Un
devis envoyé, accepté ou commandé s'archive sans question. Désarchiver efface le motif.
Champs `Quote.lostReason`, `lostNote`, `lostAt`. La page Activité affiche les motifs et
les douze derniers devis perdus. Son parcours va désormais jusqu'à la livraison : facturé
par Mikado Deco, commandé chez la marque, facture réglée, livré au client.
Code : `app/domain/loss.ts`, `app/components/quote/ArchiveDialog.tsx`.

### Marques demandées

Sur la page Marques, une architecte peut signaler une marque qui manque (vingt par jour,
doublons ignorés). La recherche sans résultat du catalogue y renvoie. Une ligne libre de
devis accepte une marque facultative. L'équipe voit, par marque : demandes, citations
dans la pratique des architectes, lignes libres de devis, commandes. Les marques absentes
du catalogue viennent en premier. Table `BrandRequest`.
Code : `app/domain/brand-demand.ts`, `app/services/brand-demand.server.ts`.

### Problème à la livraison

Sur un devis commandé, l'architecte signale un problème (pièce abîmée, manquante, pas la
bonne, autre) avec une photo facultative, réduite dans le navigateur avant l'envoi (4 Mo
au plus). L'équipe reçoit un e-mail, voit les signalements ouverts sur l'accueil et
répond depuis le devis : pris en charge, réglé, avec un mot. L'architecte reçoit un
e-mail à chaque réponse. Table `DeliveryIssue`, route `app.quotes.$id.probleme.tsx`.
Code : `app/domain/delivery-issue.ts`, `app/services/delivery-issues.server.ts`,
`app/components/orders/DeliveryIssues.tsx`, `app/components/dashboard/OpenIssues.tsx`.

### Changement de variante après l'envoi

Test fait le 14/12/2026 sur un devis envoyé dont le tissu passe de la catégorie 1 à la
catégorie 5. Deux défauts corrigés :

- après la modification, l'éditeur ne montrait plus que le client avait encore le lien de
  la révision envoyée, toujours acceptable. Un avis le dit et propose « Retirer le lien » ;
- si le client acceptait l'ancienne révision, l'éditeur montrait la version modifiée et
  disait que l'offre envoyée restait valable. Un avis dit maintenant que le client a
  accepté la R{n}, pas les modifications. La commande et la facture suivent la révision
  acceptée, comme avant.

Code : `app/domain/offer-drift.ts`.

## E-mails

Gabarit commun, direction « maison » choisie par Cyril le 04/12/2026 (inspiration Really
Good Emails) : une colonne de 600 px, le mot « MIKADO PRO » en tête, la référence du devis à
droite, un grand titre, des lignes fines, un seul bouton bleu Mikado et un pied Mikado
Deco. Tableaux et styles en ligne pour Gmail, Outlook et Apple Mail ; chaque e-mail part
aussi en texte brut, construit des mêmes blocs. Les quatre e-mails de devis l'utilisent :
révision demandée par le client, proposition acceptée, rappel de contresignature et
commande directe. Un nouvel e-mail décrit son contenu en blocs (texte, message, lignes,
liste, bouton, note) et appelle `renderMail`. Code : `app/services/mail-layout.server.ts`.

## Configuration

Variables en plus de celles de Mikado Devis (voir `.env.production.example`) :

- `APP_MODE=standalone`
- `RESEND_API_KEY` : envoi des courriels (sans elle, ils sont seulement journalisés)
- `RESEND_WEBHOOK_SECRET` : secret `whsec_…` du webhook Resend vers `/webhooks/resend`
  (événements `email.delivered`, `email.bounced`, `email.complained`). Sans lui, les
  événements sont refusés et seul l'envoi accepté est suivi.
- `MAIL_FROM` : expéditeur, par défaut `Mikado Deco Pro <noreply@mikadodeco.be>`
- `MIKADO_ALERT_EMAIL` : destinataire des alertes, par défaut `shop@mikadodeco.be`
- `PRO_SMALL_PROJECT_MAX_EUR` : plafond HTVA, en euros, d'un petit projet (acompte de 30 %
  au lieu de 40 %). Vide : pas de petit projet, toujours 40 %.
- `GOOGLE_MAPS_API_KEY` : clé Google Cloud limitée à « Places API (New) », pour la
  recherche d'adresse. Vide : champs d'adresse simples.
- `CRON_SECRET` : jeton du rappel quotidien `/internal/decisions` (Vercel Cron)
- `MAIL_SIMULATE=true` : aucun e-mail ne part, chaque envoi est journalisé (essais, préversions)
- `SHOPIFY_SHOP` : domaine `*.myshopify.com` de la boutique
- `SESSION_SECRET` : au moins 32 caractères aléatoires
- `SHOPIFY_API_KEY` et `SHOPIFY_API_SECRET` : ceux de l'app du Dev Dashboard. Le jeton
  Admin s'obtient par le « client credentials grant », qui exige que l'app et la boutique
  soient dans la même organisation du Dev Dashboard.
- `SHOPIFY_APP_URL` : l'adresse publique de l'outil (sert aux liens d'invitation).
- `INTERNAL_TOKEN` : au moins 32 caractères aléatoires. Ouvre les routes de remplissage
  de la bibliothèque (`/internal/dedar`, `designersguild`, `elitis`, `kvadrat`, `peek`,
  `rubelli`) par `Authorization: Bearer <jeton>`. Sans lui, seule une session admin les
  ouvre ; tout autre visiteur reçoit 404.

## Sécurité

- Connexion : 5 échecs sur un e-mail ou 20 depuis une même adresse IP en 15 minutes
  bloquent les essais 15 minutes (table `AuthThrottle`).
- Mot de passe oublié : lien d'une heure, usage unique, même réponse pour une adresse
  inconnue, 3 demandes par adresse et 10 par IP en 15 minutes (voir « Les accès »).
- Préversions Vercel : les branches `claude/**` et `codex/**` ne sont pas déployées
  (`vercel.json`), et une préversion n'applique jamais les migrations : elle reçoit la
  base de production.
- En-têtes : HSTS, `nosniff`, `Referrer-Policy`, `Permissions-Policy` sur toutes les
  réponses (`vercel.json`) ; en mode autonome, aucune page ne peut s'afficher dans le
  cadre d'un autre site (`frame-ancestors 'none'`).

Sans `APP_MODE`, l'application reste l'app intégrée à l'admin Shopify, comme avant.

## Charte graphique

`app/styles/charte.css` est chargée en dernier et fixe une règle par composant
(Cyril, 03/12/2026). Une nouvelle page reprend ces jetons au lieu d'en poser d'autres :

- Bleu Mikado `#2355e8` (`--mikado`, `--primary`) pour l'action principale, les liens,
  les cases cochées et le focus (Cyril, 14/12/2026 : un bleu franc qui ressort du
  fond, 5,9 pour 1 sur blanc). Une seule famille : `--mikado-hover` au survol,
  `--mikado-actif` à l'appui, `--mikado-soft` en fond léger, `--mikado-clair` sur
  fond sombre, `--mikado-ring` pour l'anneau de focus. Aucun autre bleu. L'encre (`--ink`) marque ce qui est sélectionné :
  onglet, filtre, pastille. L'ancien accent laiton (`--brass`) pointe vers le bleu.
- Boutons en pilule, 36 px de haut (44 px au doigt), 30 px pour une commande
  secondaire dans un en-tête de carte ; contour rouge pour une suppression.
- Champs à 10 px de rayon (`--radius-field`), cartes à 14 px (`--radius-card`).
- Recherche et filtres d'une liste (catalogue, marques, volet du devis) : la pilule
  blanche des boutons, pas le champ gris des formulaires (04/12/2026).
- Une vignette cliquable (photo du mood board) garde le rayon d'un champ, jamais la
  pilule. Une action qui retire ou supprime prend le contour rouge, aussi dans les
  tableaux (accès, statuts, équipe du bureau).
- Un bouton dont le libellé change pendant l'envoi garde sa largeur
  (`app/lib/steady-buttons.ts`) : ses voisins ne bougent plus au clic.
- Fiche produit : la photo s'ouvre en grand (flèches, Échap, balayage au doigt) ;
  les dimensions s'affichent en chiffres, les autres caractéristiques en cartes, les
  documents en boutons.
- Délai de la marque (Cyril, 05/12/2026, complété le 11/12/2026) : le délai que la
  marque publie elle-même, posé par l'importateur sur la fiche Shopify
  (`custom.lead_time`), affiché « Délai marque : 4-5 semaines » sur la carte du
  catalogue, sous le prix de la fiche et sous chaque produit du devis. Marques
  concernées : `BRAND_SOURCED_LEAD_TIMES` (`app/domain/lead-time.ts`), HKliving et Fermob
  au 05/12/2026. À défaut, depuis le 11/12/2026 (choix « Délai habituel en secours »),
  le délai habituel de la marque (page Marques, sinon `DEFAULT_LEAD_TIMES`), affiché
  « Estimation : 3-5 semaines ». Cette règle remplace « les estimations générales par
  marque ne s'affichent pas » du 05/12. Sans délai habituel lisible, rien.
  « Livraison souhaitée » reste la date du client.
- Tissus par catégorie de prix (Cyril, 07/12/2026) : quand `custom.product_features`
  contient « Tissus par catégorie de prix : » ou « Revêtements par catégorie de prix : »
  (canapés Develius de &Tradition), la fiche montre sous le choix de la finition un
  tableau catégorie → tissus, ligne de la finition choisie en gras
  (`app/domain/price-categories.ts`). Cette partie quitte le texte des
  caractéristiques. L'importateur tient le champ à jour ; l'outil n'écrit rien.
- Favoris retirés (Cyril, 09/12/2026) : les cœurs, la page « Mes favoris », ses
  dossiers et le filtre « Favoris » du devis (ajoutés les 07 et 08/12/2026) sont
  retirés. Son architecte n'y voyait pas de sens. Les tables `Favorite`,
  `FavoriteFolder` et `FavoriteFolderItem` restent dans la base, sans écran qui les
  lise ni les écrive : aucune migration destructive.
- Captures côté architecte en démo : `APP_DEMO_AS=<adresse d'un compte>` montre l'outil
  avec ce compte de la base locale ou de préversion.
- Page Marques : chaque carte montre le logo de la marque sur fond blanc, jamais une
  photo produit. Sans logo, le nom de la marque en capitales espacées. Mikado Deco
  pose le logo dans « Modifier » (SVG, PNG, JPEG ou WebP, 1 Mo au plus).
- Catalogue, barre du bas : une rangée fine (48 px sur ordinateur, 56 au doigt) avec
  deux pilules à menu, « Devis » (choisir ou quitter le devis) et « Pièce », le total
  et « Ouvrir le devis ». Sur téléphone, le message d'ajout s'affiche au-dessus.
- Une liste sans cadre (sections de l'accueil, tableaux) n'a pas de coin arrondi :
  un coin arrondi qui masque ce qui dépasse rogne les lettres posées au bord.
- Mouvements (Cyril, 13/12/2026, conseils retenus parmi 56) : `app/styles/mouvement.css`,
  chargée en dernier, et `app/lib/mouvement.ts`. Courts et discrets, tous coupés par
  le réglage « réduire les animations » du système (`tests/mouvement.test.ts`) :
  - bandeau passager (« Ajouté · Annuler », « Modification appliquée », mood board) :
    entrée en 200 ms, sortie en 120 ms (`useAutoDismiss` pose `data-sortie`) ;
  - menu (`.action-menu`, `.brand-picker`) : il se déploie depuis son bouton, vers le
    haut dans la barre du bas du catalogue ;
  - silhouettes : photos du catalogue tant qu'elles chargent (`data-charge`), cartes du
    volet catalogue du devis et lignes du choix de produits pendant la première recherche,
    puis fondu à peine flou ;
  - bouton `aria-busy="true"` : petit indicateur devant son libellé ; « Créer la version
    PDF » affiche les étapes du serveur (relecture des prix, version, mise en page) ;
  - proposition tout juste acceptée : la coche du bandeau se dessine une fois ;
  - total de la barre du bas du catalogue : il réagit à chaque ajout ;
  - connexion refusée : les deux champs se secouent ; inscription refusée : le message.
  - options du même jour : du catalogue à la fiche, la photo de la carte s'agrandit
    vers celle de la fiche (transition de vue, `nommerPhoto`), le reste de la page
    change sans fondu ; les chiffres du total de la barre du catalogue qui changent
    défilent (`ChiffresRoulants`) ; l'état du devis (« Enregistrement… » → état)
    arrive par un bref flou ; le chevron des liens « Voir les devis… » de l'accueil
    avance au survol.
- Couleurs d'état (13/12/2026) : un seul rouge (`--error` = `--danger`, `#b42318`) et un
  vert sourd (`--ok` `#2f6b4a`), accordés aux gris chauds et au bleu Mikado. Hauteurs
  plein écran en `svh` : elles ne bougent plus quand la barre d'adresse du téléphone
  apparaît ou disparaît.
- Aperçu des liens (13/12/2026) : la proposition au client donne vendeur et numéro, sans
  prix ni image ; l'inscription et le lien de parrainage donnent titre, accroche et
  `public/apercu-lien.png` (`app/domain/link-preview.ts`).

### Contrôle visuel avant mise en ligne

Lancer le serveur de démo avec `APP_DEMO_CATALOGUE=reel` : le catalogue fictif de huit
fiches cède la place à 34 fiches relevées sur la boutique (titres longs, « Default
Title », sept finitions, familles nombreuses). Les défauts de mise en page liés aux vrais
noms n'apparaissent qu'avec lui (06/12/2026). Le contrôle prend la première fiche du
catalogue servi, quel qu'il soit.

`npm run controle:visuel` ouvre chaque page (vue architecte, vue Mikado Deco, pages
publiques) sur grand écran (1920), ordinateur (1440), portable 13 pouces (1280), petit
écran (1024), iPad portrait et paysage, téléphone (390 et 320), ouvre les menus et la
visionneuse photo, fait défiler chaque page et relève :

- `coin-coupe` : un texte rogné par le coin arrondi d'un cadre ;
- `texte-coupe` : un texte qui dépasse de son cadre sans points de suspension ;
- `recouvert` : un bouton, un lien ou un champ caché par un autre élément, que le
  défilement ne dégage pas ; un panneau collant étroit (volet « Devis ouvert ») compte,
  seuls les bandeaux pleine largeur sont excusés ;
- `hors-ecran` : une commande qui sort de l'écran sur le côté, même si la page masque
  ce qui dépasse (barre du haut coupée à 1280 px) ;
- `texte-deborde` : un libellé plus large que son bouton, qui passe sur les voisins ;
- `debord-page` : une page qui défile de côté ;
- `hauteurs` : des boutons d'une même rangée de hauteurs différentes ;
- `decentre` : un libellé de bouton qui n'est pas centré en hauteur.

Il faut deux serveurs de démo : `APP_DEMO_MODE=true APP_MODE=standalone
APP_DEMO_AS=<compte architecte>` sur le port 3001 et la démo Mikado Deco sur le 3000,
puis `npm run controle:visuel -- --admin http://localhost:3000 [--partage <jeton>]`.
Le code de sortie est 1 s'il reste un défaut. Toute PR qui touche une feuille de
style ou un composant d'écran le lance et le joint à sa description. Sans devis dans
la base de démo, le contrôle en crée un de sept lignes depuis le catalogue
(`--sans-devis` l'en empêche) : sans devis ouvert, le volet de la fiche produit et les
pages du devis n'étaient pas contrôlés, et le recouvrement de la PR 91 est passé.

### Contrôle visuel sur chaque PR (10/12/2026)

Cyril voyait beaucoup de « micro-erreurs » : un nom de devis coupé, un titre de pièce
qui passe sur la légende, un menu hors de l'écran. Elles ne se voient qu'avec des noms
longs et sur certaines largeurs. Depuis le 10/12/2026 :

- `scripts/demo-donnees-longues.ts` (`npm run demo:noms-longs`) remplit une base de
  démo aux noms longs mais plausibles : architecte, bureau, client, trois projets,
  pièces, produits aux titres et finitions les plus longs du catalogue réaliste.
- `npm run controle:visuel:complet` remplit cette base, construit l'application, lance
  les deux serveurs de démo et passe le contrôle sur huit largeurs : téléphone 320 et
  390, iPad 820 et 1180, ordinateur 1024, 1280, 1440 et 1920 px.
- `.github/workflows/controle-visuel.yml` le lance sur chaque PR, avec `npm test`. Une
  PR qui laisse un défaut est marquée en échec ; le rapport est joint à l'exécution.

Le contrôle relève en plus :

- `tronque` : un texte coupé par des points de suspension ou limité en lignes. Un nom,
  une adresse, un montant se lisent en entier. Seule une barre compacte qui garde le
  nom entier dans un menu et une infobulle peut couper, marquée
  `data-coupe-admise="raison"` (barre du bas du catalogue) ;
- `chevauche` : deux textes d'une même couche posés l'un sur l'autre (un bandeau collant
  ou un menu ouvert au-dessus de la page ne compte pas) ;
- `mot-coupe` : un mot partagé sur deux lignes.

Les titres modifiables sur place (nom du projet, nom de pièce) passent par
`app/components/TitreChamp.tsx` : un champ qui grandit avec son texte au lieu de finir
en « … ».

### Noms de classe (06/12/2026)

Une classe stylée seule (`.nom { display: grid; … }`) s'applique à tous les écrans qui
la posent. La PR 91 a donné au résumé de fiche du devis la classe `.product-info`, déjà
celle de la colonne de la fiche du catalogue : la grille du résumé a cassé la fiche.
`tests/css-collisions.test.ts` (dans `npm test`) refuse une nouvelle classe de mise en
page posée par deux écrans ; `node scripts/collisions-css.mjs` liste celles qui existent.
Une classe neuve se préfixe du nom de son composant (`product-summary-photo`) ou se
limite à son parent. Les partages voulus sont dans `tests/css-collisions.baseline.json`.
Les corrections de la revue écran par écran du 06/12/2026 sont dans
`app/styles/ecrans.css`, chargée en dernier, chaque règle limitée à son écran.

## Essai local

`npm run dev:local` ouvre la démonstration avec un catalogue fictif, sans Shopify ni
connexion. Il faut un Postgres local (`DATABASE_URL` dans `.env`, voir `.env.example`).

## Mise en ligne sur Vercel

La base est Postgres (Neon, ajouté depuis l'onglet « Storage » du projet Vercel). Sur Vercel :

1. Importer le dépôt `mikado-b2b` dans l'équipe Vercel (offre Pro).
2. Storage → créer une base Neon, région Francfort, reliée au projet. L'intégration fournit
   `DATABASE_URL` et `DATABASE_URL_UNPOOLED`, avec une branche de base par Preview.
   Prisma Postgres (région Francfort) convient aussi : `scripts/vercel-build.sh` prend la
   première connexion fournie (`DATABASE_URL_UNPOOLED`, `POSTGRES_URL_NON_POOLING`,
   `POSTGRES_URL` ou `DATABASE_URL`).
3. Variables d'environnement : `APP_MODE`, `SHOPIFY_SHOP`, `SHOPIFY_API_KEY`,
   `SHOPIFY_API_SECRET`, `SHOPIFY_APP_URL`, `SESSION_SECRET`, `SCOPES`, et les
   coordonnées vendeur (`SELLER_*`) pour le PDF.
4. Le build (`npm run vercel-build`, soit `scripts/vercel-build.sh`) construit l'app, puis applique les migrations
   si la construction a réussi. La cible doit être explicite : `VERCEL_ENV` (variable système de Vercel, à laisser
   exposée) vaut `production`, `preview` ou `development` ; sans elle, le build s'arrête sans rien migrer. Une
   préversion dont la base `PREVIEW_*` est la même que la base sans préfixe est refusée. Les fonctions tournent à
   Francfort (`vercel.json`).
5. Domaine : `pro.mikadodeco.be`, avec un enregistrement CNAME chez GoDaddy vers
   l'adresse indiquée par Vercel.
6. Premier accès, sans terminal : définir `BOOTSTRAP_ADMIN_EMAIL` (l'e-mail de Cyril) et
   `BOOTSTRAP_TOKEN` (32 caractères aléatoires ou plus), puis ouvrir
   `https://pro.mikadodeco.be/premier-acces?jeton=<BOOTSTRAP_TOKEN>`. La page mène au choix
   du mot de passe. Secours si l'e-mail ne passe pas : rouvrir la même adresse donne un
   nouveau lien pour cet accès admin. Retirer `BOOTSTRAP_TOKEN` ferme la page.

Le PDF utilise `@sparticuz/chromium` sur Vercel (fonction de 60 s et 2 Go) et le Chromium
de Playwright ailleurs.

Une seule instance rend le PDF d'une révision : un bail en base (`Revision.pdfRenderStartedAt`,
75 s) le réserve. Une autre demande pour la même révision reçoit 202 et l'état du rendu
(`GET /app/quotes/<id>/pdf?version=<v>`), et l'éditeur redemande toutes les 3 s jusqu'au document
figé. Dans une instance, une demande qui attend plus de 8 s dans la file rend la main de la même
façon. Un échec est noté (`pdfRenderError`, `pdfRenderAttempts`) et la demande suivante relance
le rendu ; « Préparer le PDF » garde la version figée même si le rendu échoue.

**Facturation Odoo : non disponible sur Vercel pour l'instant.** Le pont Odoo est un
script Python et le worker tourne en continu ; ni l'un ni l'autre n'existe dans une
fonction Vercel. L'automatisation était déjà désactivée. La porter en TypeScript, avec une
tâche planifiée Vercel, sera un chantier à part.

## Tests

```sh
npm test                      # unitaires
TEST_DATABASE_URL=postgresql://… npm run test:integration   # Postgres, schéma jetable
```

## Protections du parrainage (Cyril, 03/12/2026)

- La commission n'est **acquise** que quand le filleul a payé la facture de Mikado Deco : « Noter payé » dans « À facturer ». Avant, elle est « à venir ».
- Un **avoir** (marchandise HTVA au prix pro) réduit la base ; les avoirs cumulés ne dépassent pas la marchandise facturée. Un avoir total annule la commission.
- **Relevés** (Parrainage, vue Mikado Deco) : « Établir les relevés » fige, pour chaque parrain, les commissions des factures payées jusqu'à la date choisie (PAR-AAAA-NNN). Une décision n'entre que pour la différence avec ce qui est déjà relevé : rien deux fois, et un avoir arrivé après coup revient en négatif au relevé suivant. La base refuse toute modification d'un relevé ou de ses lignes.
- Pas de commission entre deux comptes au même numéro de TVA, ni pour un compte Mikado Studio ; un compte n'a qu'un parrain, et il ne change plus une fois une commission relevée.
- **Crédit sur facture** (Cyril, 03/12/2026) : un relevé ajoute ses commissions au crédit du parrain. Quand Mikado Deco marque comme facturé un devis du parrain adressé à lui (« À facturer »), l'outil établit son relevé et déduit le crédit dans la même transaction : « Crédit parrainage −X · à facturer Y HTVA ». Le crédit est plafonné à la facture ; le reste attend la suivante. Le montant affiché doit être celui que l'outil recalcule à l'enregistrement, sinon la facturation est refusée et la page se recharge.
- Une facture n'utilise le crédit qu'une fois (index unique sur les utilisations actives, verrou commun à tous les mouvements du parrainage). Une utilisation ne se modifie ni ne se supprime ; seule son annulation est permise, une fois.
- Un avoir sur une facture qui a utilisé du crédit ramène le crédit à ce qui reste facturé (au prorata, livraison comprise) ; le surplus revient au solde. Un avoir total rend tout le crédit. Un avoir chez un filleul revient en négatif au relevé suivant et réduit le crédit suivant.
- Le crédit inutilisé se verse en fin d'année : « Noter le versement » (Parrainage, sous chaque parrain) relève ce qui est acquis et verse tout le solde, une fois. Les relevés notés réglés avant ce mode sont repris comme versés par la migration `20261203150000_referral_credit`.
