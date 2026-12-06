# Corrections de l'audit Mikado Pro : mise en ligne et retour arrière

Note d'exploitation pour les corrections de l'audit (branche
`claude/project-thread-xzski1`). Le suivi détaillé des 100 constats reste hors
du dépôt.

## Migrations

Toutes sont additives. Aucune ne supprime ni ne réécrit de données.

| Migration | Effet | Retour arrière |
| --- | --- | --- |
| `20261206090000_audit_log` | table `AuditLog` (journal des actions sensibles) | la table peut rester |
| `20261206091000_invite_purpose` | `Invite.purpose`, défaut `activation` | colonne ignorée par l'ancien code |
| `20261206092000_identity_verified` | `User.identityVerifiedAt`, rempli à la date de migration pour les comptes existants | colonne ignorée par l'ancien code |
| `20261206093000_revision_prices_verified` | `Revision.pricesVerifiedAt`, `Revision.debtor` (vides pour les versions existantes) | colonnes ignorées par l'ancien code |
| `20261206094000_one_active_decision` | index unique partiel : une décision active par version | `DROP INDEX "QuoteDecision_one_active_per_revision";` |
| `20261206100000_session_version` | `User.sessionVersion`, défaut 0 (constat 45) | colonne ignorée par l'ancien code |
| `20261206101000_can_commit` | `User.canCommit`, défaut vrai (constat 03) | colonne ignorée par l'ancien code |
| `20261206102000_share_copied` | `QuoteShare.copiedAt`, vide pour les liens existants (constat 21) | colonne ignorée par l'ancien code |
| `20261206103000_mail_outbox` | table `MailOutbox` (file d'envoi des avis) ; `DecisionReminder.deliveredAt`, `bouncedAt` et index sur `providerId` (constats 90, 91) | la table et les colonnes peuvent rester ; l'ancien code ne les lit pas |
| `20261206104000_order_tracking` | `BrandOrder.received` (`{}` par défaut), `expectedAt`, `revisedAt`, `delayCause` ; index `Quote(shop, deliveredAt)` (constats 36, 72, 76) | colonnes et index ignorés par l'ancien code ; les réceptions partielles notées restent en base |
| `20261206105000_invoice_ledger` | `QuoteDecision.invoiceNumber` (index unique partiel quand il est posé), `accountingCheckedAt`, `accountingIssue` (constats 38, 84) | colonnes ignorées par l'ancien code ; l'index unique reste sans effet sur les lignes sans numéro |
| `20261206106000_margin_alert` | `FirmProfile.marginAlert` (seuil privé d'alerte de marge, constat 14) | colonne nullable ignorée par l'ancien code |
| `20261206107000_pdf_lease` | `Revision.pdfRenderStartedAt`, `pdfRenderError`, `pdfRenderAttempts` (bail de rendu du PDF par révision, constat 80) | colonnes ignorées par l'ancien code ; un bail resté posé expire seul après 75 s |
| `20261206108000_acceptance_request` | table `AcceptanceRequest` et `QuoteDecision.confirmedEmail`, `requestedAt` (accord ferme confirmé par un lien envoyé au client, constat 23) | table et colonnes ignorées par l'ancien code ; au retour arrière, la page publique reprend l'accord en un temps et les demandes en cours restent sans effet |

### Contrôle avant la dernière migration

L'index échoue, sans rien modifier, si une version porte déjà deux décisions
actives. À lancer en lecture seule avant `prisma migrate deploy` :

```sql
SELECT "revisionId", count(*) AS actives, array_agg(id ORDER BY "acceptedAt") AS decisions
FROM "QuoteDecision"
WHERE status <> 'reopened'
GROUP BY "revisionId"
HAVING count(*) > 1;
```

Aucune ligne : la migration passe. Sinon, Mikado Deco choisit la décision à
garder avant la migration ; l'outil ne tranche pas.

## Mise en ligne progressive

1. Sauvegarde de la base (`scripts/backup-pg.mjs backup`, voir
   `docs/exploitation.md`) et vérification de l'archive.
2. Requête de contrôle ci-dessus.
3. Déploiement d'une préversion sur une copie de la base, puis contrôle :
   `npm run test`, `npm run test:integration` sur base jetable,
   `node scripts/controle-ajout-fiche.mjs` en démo.
4. Mise en production par Mikado Deco. Après : ouvrir une fiche catalogue avec
   le devis ouvert, contresigner un devis de test, regarder le journal
   (`AuditLog`) et les logs `[catalogue]`.

## Retour arrière par lot

Chaque constat est un commit distinct : `git revert <commit>` suffit. Les
migrations restent en place ; l'ancien code ignore les colonnes ajoutées.
Seul l'index de la dernière migration doit être retiré si l'on revient avant
le commit du constat 71.

## Comptes existants après déploiement

- Comptes créés avant la migration : identité considérée comme vérifiée.
- Bureaux ouverts automatiquement depuis le formulaire d'inscription :
  « Bureau à vérifier » dans Accès, bouton « Confirmer le bureau ».
- Versions publiées avant le déploiement : prix relus auprès de Shopify à la
  commande ou à la contresignature, débiteur déduit du compte comme avant.
