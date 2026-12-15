# Vérification formelle du devis

Trois contrôles couvrent ce qui coûte le plus cher quand il casse : l'accord
du client et la commande, le code de signature, et les montants. La marche à
suivre pour un agent est dans `.claude/skills/verifier-devis/SKILL.md`.

```sh
bash verification/devis/verifier.sh            # modèles TLA+ et montants, moins de 10 s
ONLY=verification-devis TEST_DATABASE_URL=postgresql://… npm run test:integration   # rejeux sur Postgres
```

## Règles vérifiées

| Règle | En clair | Ce qui casse sinon |
|---|---|---|
| `OneLiveOrder` | Un devis n'a jamais deux commandes en cours. | Deux commandes, deux factures pour un même projet. |
| `QuoteFollowsOrder` | Un devis accepté a une commande en cours ; une commande en cours vit sur un devis accepté ou rangé. | L'architecte modifie ou renvoie un devis déjà commandé. |
| `NoSignatureOnReplacedLink` | Le client n'a pas signé une proposition que l'architecte a remplacée. | Le client signe, puis lit sur sa page que la proposition est remplacée. |
| `OnlySignedLinkOpen` | Après un accord, le seul lien ouvert est celui que le client a signé. | Un autre lien reste ouvert sur un devis déjà commandé. |
| `LostMeansNoOrder` | Un devis compté perdu n'a pas de commande en cours. | Les motifs de perte comptent des devis vendus. |
| `AttemptsCapped` | Personne ne peut essayer plus de `CODE_ATTEMPTS` codes sur une demande. | Des requêtes parallèles devinent le code à 6 chiffres. |
| montants | TVAC = HTVA + TVA ; acompte + solde = TVAC ; au prix de la boutique, TVAC du devis = total Shopify ; avoirs + parrainage + dû = facturé ; rien de négatif ; acompte plafonné au dû. | Un montant faux sur le devis, la page client ou la facture de Mikado Deco. |

## Correspondance avec le code

`Devis.tla` (TLC, `MaxRevisions = 2`, `MaxShares = 3`, `MaxDecisions = 2`, 7 155 états) :

| Action du modèle | Code |
|---|---|
| `Publish` | `saveQuote` (`app/services/quotes.server.ts`) puis `publishQuote` (`app/services/conversion.server.ts`) |
| `CreateShare` | `createShare` (`app/services/share.server.ts`) |
| `RevokeShares` | `revokeShares` (`app/services/share.server.ts`) |
| `ClientLocks`, `ClientCommits` | `recordAcceptance` (`app/services/decision.server.ts`), appelée par `consume` (`app/services/acceptance-confirm.server.ts`) |
| `OrderDirect` | `orderDirect` (`app/services/decision.server.ts`) |
| `Sign` | `signDecision` |
| `Reopen` | `reopenDecision` |
| `Cancel` | `cancelSignedDecision` |
| `Invoice` | `markInvoiced` |
| `Shelve` | `archiveQuote`, `trashQuote`, `unarchiveQuote`, `restoreTrashedQuote` (`app/services/quotes.server.ts`) |

`CodeSignature.tla` (TLC, 3 requêtes parallèles, `CodeAttempts = 2`) :
`Compare` et `RecordMiss` sont les deux écritures de `confirmWithCode`
(`app/services/acceptance-confirm.server.ts`).

`montants.check.ts` appelle `fiscalTotals` (`app/domain/quote.ts`),
`invoiceBalance` (`app/domain/invoice-balance.ts`) et `proDeposit`
(`app/domain/pro-deposit.ts`) sur une grille finie : 171 600 contrôles.

`tests/integration/verification-devis.test.ts` rejoue sur Postgres chaque
chemin que TLC a trouvé dans le code du 14/12/2026, avant correction.

## Hors champ

- Plusieurs devis, plusieurs bureaux, les droits d'accès (`loadForActor`,
  `requireCommitRight`) : le modèle suit un devis et suppose l'acteur autorisé.
- La conversion en commande Shopify (`convertQuote`, statut `converted`), la
  facturation Odoo, le crédit de parrainage (`applyCredit`, `adjustCredit`).
- Les échéances : expiration du lien, du code et de la contresignature. Une
  action qui exige un lien valable le suppose valable.
- Le bon code tapé par le client : `CodeSignature` ne suit que des codes faux.
- Les montants hors de la grille : lots, options, franchise de TVA, remise pro
  (`proBilling`). Une grille finie ne couvre que ses valeurs.
