---
name: verifier-devis
description: "Vérifie formellement le devis de Mikado Pro : accord du client, code de signature, commande directe, contresignature, liens client, archives et corbeille, montants. À lancer avant de pousser toute modification des fonctions couvertes (decision.server.ts, share.server.ts, acceptance-confirm.server.ts, quotes.server.ts, publishQuote, fiscalTotals, invoiceBalance, proDeposit), et pour /verifier-devis."
---

# Vérifier le devis

Les tests couvrent les cas écrits. Ici, TLC explore tous les ordres possibles
des transactions d'un devis dans un modèle borné, et un contrôle exhaustif
passe une grille de montants dans les vraies fonctions. Les fichiers sont dans
`verification/devis/` ; `verification/devis/README.md` donne les règles en
clair, la table entre actions du modèle et fonctions, et ce qui est hors champ.

## 1. Le changement touche-t-il le code vérifié ?

Dernière synchronisation confirmée : commit `bd41a79886b6355025b49141d8b772b8716545a7`.

```sh
git diff --stat bd41a79886b6355025b49141d8b772b8716545a7 -- \
  app/services/decision.server.ts app/services/share.server.ts \
  app/services/acceptance-confirm.server.ts app/services/quotes.server.ts \
  app/services/conversion.server.ts app/domain/quote.ts \
  app/domain/invoice-balance.ts app/domain/pro-deposit.ts \
  app/domain/acceptance-confirm.ts app/domain/loss.ts
```

Fonctions couvertes, et l'action du modèle qui les décrit :

| Fichier | Fonctions | Modèle |
|---|---|---|
| `app/services/decision.server.ts` | `recordAcceptance`, `orderDirect`, `signDecision`, `reopenDecision`, `cancelSignedDecision`, `markInvoiced` | `Devis.tla` : `ClientLocks`/`ClientCommits`, `OrderDirect`, `Sign`, `Reopen`, `Cancel`, `Invoice` |
| `app/services/share.server.ts` | `createShare`, `revokeShares` | `CreateShare`, `RevokeShares` |
| `app/services/conversion.server.ts` | `publishQuote` (avec `saveQuote`) | `Publish` |
| `app/services/quotes.server.ts` | `archiveQuote`, `trashQuote`, `unarchiveQuote`, `restoreTrashedQuote`, `businessStatus` | `Shelve` |
| `app/services/acceptance-confirm.server.ts` | `confirmWithCode` | `CodeSignature.tla` : `Compare`, `RecordMiss` |
| `app/domain/loss.ts` | `canDeclareLoss` | `Shelve`, branche `archive` |
| `app/domain/quote.ts`, `invoice-balance.ts`, `pro-deposit.ts` | `fiscalTotals`, `invoiceBalance`, `proDeposit` | `montants.check.ts` |

Si le diff ne touche aucune de ces fonctions, ni un nouvel appel qui écrit
`Quote.status`, `QuoteShare.revokedAt`, `QuoteDecision.status`,
`Quote.lostReason` ou `AcceptanceRequest.attempts`, la vérification n'a pas
besoin d'un nouveau passage. Un nouvel endroit qui écrit l'un de ces champs
est une action à ajouter au modèle.

## 2. Remettre le modèle d'accord avec le code

Lis la fonction changée et compare-la à son action. Trois points décident :

- **Le verrou.** Une transaction qui commence par
  ``SELECT id FROM "Quote" WHERE id = … FOR UPDATE``, ou qui écrit la ligne
  `Quote`, attend le verrou : son action porte `lock = "none"`. Une
  transaction qui n'écrit que `QuoteShare`, `QuoteDecision` ou
  `AcceptanceRequest` ne l'attend pas.
- **L'atomicité.** Une action est une transaction entière, lue et écrite sous
  le même verrou. Si le code lit sans verrou puis écrit plus tard, coupe
  l'action en deux, avec une variable pour ce qui a été lu (comme
  `ClientLocks` et `ClientCommits`).
- **La condition d'écriture.** Un `updateMany({ where: { status: … } })` est
  une garde de l'action ; un `update` sans condition n'en est pas une.

Ne retouche jamais une règle (`OneLiveOrder`, etc.) pour faire passer un
changement. Une règle ne change que sur une décision de Cyril, et la PR le
dit.

## 3. Lancer

```sh
bash verification/devis/verifier.sh
```

Moins de 10 secondes. Le script télécharge une fois `tla2tools.jar` 1.7.4
depuis GitHub dans `~/.cache/mikado-verification` et contrôle son empreinte ;
`TLA2TOOLS=/chemin/tla2tools.jar` évite le téléchargement. Java 11 ou plus est
nécessaire. Sortie attendue : trois lignes « aucune règle cassée », code 0.

Puis les rejeux sur une vraie base, si Postgres tourne :

```sh
ONLY=verification-devis TEST_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/mikado_test npm run test:integration
```

## 4. Lire un échec

Lis chaque résultat TLC avec la skill pstack `/statechart` : elle donne le
plus court chemin qui casse une règle, en mots, et un schéma des états quand
tout passe. Raconte ensuite le chemin dans les mots du code (« le client a pris
le verrou et relu son lien ; l'architecte renvoie un lien ; l'accord est
enregistré »).

Vrai bug ou erreur de modèle ? Rejoue le chemin sur le vrai code, une étape
par action, dans `tests/integration/verification-devis.test.ts`. La fonction
`acceptWhile` arrête la transaction d'accord, verrou pris, le temps qu'une
autre action démarre ; le test du code tient la ligne `AcceptanceRequest` sous
verrou pour que toutes les requêtes lisent avant d'écrire. Si le rejeu casse
aussi, c'est un bug : rapporte-le avec le chemin, sans affaiblir la règle. Si
le rejeu passe, le modèle se trompe : corrige l'action, en citant la ligne de
code qui la contredit.

Pour `montants.check.ts`, la commande imprime le premier contre-exemple en
centimes : il se rejoue tel quel dans `node --import tsx`.

## 5. Avancer la synchronisation

Quand le modèle décrit de nouveau le code et que tout passe, remplace le
commit de la section 1 par le commit vérifié, et ajoute le rejeu du chemin
trouvé s'il y en a eu un. N'avance pas le commit sans avoir relu chaque
fonction changée contre son action.
