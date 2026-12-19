# Vitesse de l'outil pro : mesurer, puis accélérer

Cyril, 14/12/2026 : « Comment tu peux améliorer un truc que tu ne peux pas mesurer ? »
Ce document dit comment la vitesse se mesure, donne le point de départ du 14/12/2026 et
classe les gains possibles.

## Trois mesures

| Mesure | Ce qu'elle dit | Où la lire |
|---|---|---|
| Vercel Speed Insights | Vitesse vécue par les vraies personnes connectées (architectes, Mikado Deco), page par page : premier affichage, LCP, réaction aux clics (INP), décalages (CLS), temps serveur (TTFB). | Tableau de bord Vercel du projet `mikado-b2b`, onglet Speed Insights. Actif depuis la PR 226 (`app/components/MesureVitesse.tsx`). |
| Lighthouse et temps serveur, sur chaque PR | Note et temps de chaque page côté architecte et côté Mikado Deco, sur téléphone et sur ordinateur ; la PR échoue si une page dépasse un plafond. | Workflow « Vitesse » (`.github/workflows/vitesse.yml`) : tableau dans le résumé de l'exécution, rapports Lighthouse complets joints. En local : `npm run vitesse`. |
| Poids JS par page | Ko de JavaScript (brotli, gzip, brut) que chaque page charge à la première ouverture, et les fichiers les plus lourds. | `npm run build && npm run poids:js -- --detail /app/catalogue`. Tourne aussi dans le workflow « Vitesse ». |

Pourquoi ni PageSpeed Insights ni Sentry : PageSpeed Insights (et son API Google Cloud)
ouvre la page depuis les serveurs de Google, sans session ; derrière la connexion, il ne
voit que la page de connexion. Lighthouse fait la même mesure, ici, sur des serveurs de
démo connectés en architecte et en Mikado Deco. Sentry suit surtout les erreurs ; Speed
Insights couvre déjà la vitesse réelle.

Limites de la mesure de laboratoire : les serveurs de démo tournent avec la base locale
et le catalogue de démonstration, sans Shopify. Elle compare deux versions sur la même
machine (poids, rendu, JavaScript) ; elle ne voit pas l'attente de Shopify ni les
démarrages à froid. Ceux-là se lisent dans Speed Insights et dans les relevés en ligne
ci-dessous.

Plafonds : `scripts/vitesse-budgets.json`. Un plafond se baisse quand une PR fait gagner
du terrain ; il ne se relève que sur décision de Cyril.

## Point de départ, 14/12/2026

### En laboratoire (Lighthouse, construction de production, serveurs de démo)

- Note Lighthouse : 92 à 100 sur téléphone, 100 sur ordinateur, pour les 18 pages mesurées.
- Plus grand élément affiché (LCP) sur téléphone : 1,1 s pour la plupart des pages ;
  2,1 à 3,3 s pour le catalogue, la planche (moodboard) et la sélection, où c'est une photo.
- Temps de blocage (TBT) : 0 à 110 ms. Aucun décalage de mise en page (CLS 0).
- JavaScript à la première ouverture : 83 Ko (connexion) à 181 Ko (devis) en brotli.
  React et React Router en font 75 Ko sur chaque page.

### En ligne (pro.mikadodeco.be, compte Mikado Deco, 14/12/2026 vers 23 h, heure de Bruxelles)

Données d'une page lors d'un clic dans l'outil (`.data`), cinq appels de suite :

| Page | 1er appel | Appels suivants |
|---|---:|---:|
| Accueil | 277 ms | 190 à 230 ms |
| Catalogue | 1 172 ms | 110 à 160 ms |
| Recherche « chaise », « lampe », « vitra », « table basse » | 830 à 1 080 ms | 190 à 330 ms |
| Fiche produit | 210 à 260 ms | 75 à 140 ms |
| Devis, commandes, à facturer, utilisateurs, parrainage | 90 à 180 ms | 65 à 230 ms |
| Matières | 480 ms | 330 à 490 ms (69 Ko de données) |

Journaux Vercel du 14/12 : une ouverture de la page Matières a lancé une cinquantaine de
demandes de photos à la fois, chacune sur une instance serveur neuve ; à 21 h 47, une
visite a attendu une connexion à la base (« Timed out fetching a new connection from the
connection pool », limite de 5).

## Tri du catalogue

La page d'accueil du catalogue et la recherche libre par pertinence gardent la lecture
paginée de Shopify. À l'ouverture des filtres, la liste des designers est disponible
même sans marque. Pour une sélection de marques, catégories ou designers et pour
les tris explicites, le serveur filtre et classe les fiches avant de charger les
cartes de la page. Pour un modèle, il retient le prix de départ et additionne les
finitions des versions sélectionnées. Dans le volet du devis, chaque version
reste une fiche distincte pour ouvrir ses propres finitions.

Le curseur des résultats indexés vérifie l'ordre des fiches déjà parcourues.
Quand une modification de prix ou de finitions change cet ordre entre deux
pages, la nouvelle première page remplace le classement précédent. Sinon,
le chargement continue à partir de la dernière fiche lue.

La tâche Vercel `/internal/catalogue` utilise le même `CRON_SECRET` que les autres
tâches planifiées. Elle écrit dans `ReadCache` un index compressé par boutique,
sans images ni liste de variantes. Elle relit les modifications toutes les dix
minutes et reconstruit l'index complet chaque jour pour retirer aussi les fiches
supprimées. Chaque instance en garde une copie en mémoire pendant deux minutes.

La tâche dispose de cinq minutes. Elle cesse de demander des pages après quatre
minutes afin de pouvoir terminer la lecture Shopify en cours et sauvegarder le
résultat. La copie de travail est distincte de l'index publié. Elle est enregistrée
toutes les quinze pages, en cas de panne Shopify et à la pause. La tâche suivante
reprend après le dernier identifiant traité. L'actualisation suivante relit les
changements depuis le début du relevé, avec deux minutes de recouvrement.

Un verrou par boutique empêche deux instances de publier des résultats concurrents.
Il expire si l'instance s'arrête brutalement. Seule l'instance qui détient encore
le verrou peut remplacer l'index complet. Les journaux du serveur indiquent la durée,
les pages traitées, le nombre de fiches et le résultat de chaque passage.
`complete` indique une publication, `paused` une reprise au passage suivant
et `busy` un traitement déjà en cours.

Après la première mise en ligne, la première demande de tri ou de filtre peut
attendre la création de l'index si la tâche n'a pas encore abouti. Une actualisation
interrompue laisse l'index précédent disponible. Le serveur vérifie la visibilité
et le stock demandé en relisant les cartes. Les fiches produit et le devis gardent
leurs propres lectures de prix.

## Gains classés

Une page déjà ouverte répond en 100 à 250 ms. Les attentes longues sont celles qui
passent par Shopify ou par une instance neuve. C'est là que le facteur 10 existe.

1. **Catalogue copié dans la base de l'outil.** Au 14/12, chaque recherche, filtre ou
   page de catalogue jamais vue interrogeait l'API Admin Shopify : 0,8 à 1,2 s mesurées. Une copie
   des 23 552 fiches et 179 280 variantes dans Postgres, tenue à jour par les webhooks
   Shopify (fiches, stock) et relue chaque nuit, ramènerait ces lectures vers 50 à
   150 ms, soit 8 à 10 fois plus vite sur le cœur de l'outil. Chantier de plusieurs
   jours : webhooks à déclarer dans `shopify.app.toml` (`shopify app deploy`), table,
   recherche tolérante en base. Décision de Cyril.
2. **Photos de matières hors du serveur.** Les vignettes réduites gardées dans un
   stockage servi par le CDN (Vercel Blob) ne réveillent plus une instance par photo et
   ne prennent plus de connexion à la base. Gain : la première ouverture de Matières
   et d'Échantillons (jusqu'à 2 s par vignette d'après la PR 226), et plus d'attente de
   connexion pour les autres visites.
3. **Connexions à la base.** Limite de 5 connexions par instance avec le pool de
   Prisma. Utiliser le pooler de transactions Supabase et régler `connection_limit` limite
   les attentes de 10 s vues le 14/12.
4. **Page Matières.** 330 à 490 ms à chaque ouverture pour 69 Ko : la liste se lit en
   entier. La découper ou la garder en cache la ramènerait près des autres pages.
5. **JavaScript.** 83 à 181 Ko : déjà léger. Le schéma zod (22 Ko) part encore avec
   14 pages et la page devis pèse 41 Ko à elle seule. Gain possible : 10 à 25 % de
   JavaScript sur ces pages, pas un facteur 10.
