# Statistiques et essai client

## Administration → Rubriques → Personnaliser le menu

Choisissez un à cinq raccourcis. Décochez un raccourci pour libérer une place, puis enregistrez. Les autres pages restent dans Rubriques. Sur mobile, ouvrez Menu.

Le classement compte les 100 dernières ouvertures de rubriques à partir de la première utilisation sur ce navigateur. Changer les filtres ou passer d’un devis à l’autre dans la même rubrique ne compte pas comme une nouvelle ouverture. Le navigateur conserve seulement les noms des rubriques par compte, sans le détail des pages. « Utiliser les plus consultées » prépare une sélection que vous pouvez ajuster avant d’enregistrer. L’ordre ne change ensuite que sur demande.

Dans Activité, les comptes de la boutique apparaissent en tête avec leur adresse. Les administrateurs sont visibles dans Accès et ne comptent pas dans les visites des architectes. Les règles du design restent accessibles depuis le profil.

## Administration → Statistiques

Le tableau porte sur Mikado Pro. On choisit une fenêtre glissante de 7, 30, 90 ou 365 jours.

- **Devis modifiés** compte les devis non supprimés dont la dernière modification appartient à la période. Une référence présente dans plusieurs pièces compte une fois. Le tableau inclut les alternatives et les options proposées.
- **Commandes** compte les décisions contresignées et facturées par date de contresignature, ou par date d’accord sur un ancien dossier sans cette date. Une commande directe compte dès sa signature. Les accords en attente, annulations et réouvertures sont exclus. Un brouillon Shopify seul ne suffit pas.
- **Unités** reprend la révision signée, les variantes et options effectivement retenues et les quantités des composants des lots. Les frais de livraison et les services sont exclus.
- **Commandé HTVA** reprend le montant figé à la signature avant avoirs, au prix pro pour les bureaux. Pour les anciens dossiers sans montant de facturation exploitable, le montant client sert de repli.
- **Sans commande** montre les références proposées sur la période et absentes des commandes de la même période. Les produits jamais proposés dans Mikado Pro ne figurent pas dans ce classement.
- **Architectes** exclut les comptes internes. Un architecte actif a au moins une visite sur la période. Les durées sont estimées et limitées à la période. Cliquer sur un nom ouvre son activité.

## Boutique → Plus → Essai client

Le parcours utilise un devis fictif, deux variantes et une option. Ouvrir le premier e-mail, choisir les produits, cocher les accords puis recopier le code reçu dans la boîte simulée. La boutique peut ensuite simuler la contresignature ou la réouverture. Recommencer efface la simulation.

Les formulaires de cette page ne créent aucun devis, accord, paiement, message sortant ou facture. Les e-mails utilisent les modèles du site sans pièces jointes ni coordonnées de virement.

## Échantillons

La gestion et les demandes restent accessibles dans l’administration. La diffusion aux architectes est désactivée par défaut. Après validation du stock, définir `ARCHITECT_SAMPLES=true` dans l’environnement de déploiement et redéployer pour l’ouvrir. Retirer cette valeur et redéployer pour refermer l’accès sans supprimer de données.
