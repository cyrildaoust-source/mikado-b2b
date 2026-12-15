---------------------------- MODULE Devis ----------------------------
(***************************************************************************)
(* Cycle de vie d'un devis, de ses liens client et de ses décisions.       *)
(* Chaque action est une transaction Postgres de app/services/ (table de   *)
(* correspondance dans README.md). recordAcceptance est coupée en deux     *)
(* actions : elle prend le verrou du devis, relit le lien, puis écrit.     *)
(* Postgres est en READ COMMITTED : une action qui écrit la ligne Quote ou *)
(* prend son verrou attend que le verrou soit libre (lock = "none").       *)
(* Sign et Invoice n'écrivent que QuoteDecision et ne l'attendent pas.     *)
(***************************************************************************)
EXTENDS Naturals, Sequences, FiniteSets

CONSTANTS MaxRevisions, MaxShares, MaxDecisions

VARIABLES
    quote,        \* Quote.status : "draft", "accepted", "archived" ou "deleted"
    lost,         \* Quote.lostReason posé (devis perdu)
    revisions,    \* révisions figées : publishedNumber le plus haut
    shares,       \* QuoteShare : [rev, revoked, replaced]
    decisions,    \* QuoteDecision : [share, rev, status, direct]
    lock,         \* verrou FOR UPDATE de la ligne Quote : "none" ou "client"
    client,       \* recordAcceptance : "idle" ou "locked"
    clientShare   \* lien relu sous verrou par recordAcceptance

vars == <<quote, lost, revisions, shares, decisions, lock, client,
          clientShare>>

Live == {"accepted", "signed", "invoiced"}
ShareIds == 1..Len(shares)
DecisionIds == 1..Len(decisions)
LiveDecisions == {d \in DecisionIds : decisions[d].status \in Live}

\* quoteShare.updateMany({ where: { quoteId, revokedAt: null }, data: { revokedAt } })
RevokeAll(replacing) ==
    [i \in ShareIds |->
        IF shares[i].revoked THEN shares[i]
        ELSE [shares[i] EXCEPT !.revoked = TRUE, !.replaced = replacing]]

Init ==
    /\ quote = "draft"
    /\ lost = FALSE
    /\ revisions = 0
    /\ shares = <<>>
    /\ decisions = <<>>
    /\ lock = "none"
    /\ client = "idle"
    /\ clientShare = 0

\* saveQuote puis conversion.server.ts publishQuote : nouvelle révision figée
\* sous le verrou du devis ; le lien de l'ancienne révision est remplacé.
Publish ==
    /\ quote = "draft"
    /\ lock = "none"
    /\ revisions < MaxRevisions
    /\ revisions' = revisions + 1
    /\ shares' = RevokeAll(TRUE)
    /\ UNCHANGED <<quote, lost, decisions, lock, client, clientShare>>

\* share.server.ts createShare : sous le verrou du devis, retire les liens
\* actifs (replacedAt) et crée le lien de la dernière révision.
CreateShare ==
    /\ lock = "none"
    /\ quote = "draft"
    /\ revisions >= 1
    /\ Len(shares) < MaxShares
    /\ shares' = Append(RevokeAll(TRUE),
                        [rev |-> revisions, revoked |-> FALSE, replaced |-> FALSE])
    /\ UNCHANGED <<quote, lost, revisions, decisions, lock, client, clientShare>>

\* share.server.ts revokeShares : sous le verrou du devis (constat 69).
RevokeShares ==
    /\ lock = "none"
    /\ shares' = RevokeAll(FALSE)
    /\ UNCHANGED <<quote, lost, revisions, decisions, lock, client, clientShare>>

\* decision.server.ts recordAcceptance, premier temps : SELECT ... FOR UPDATE
\* sur Quote, puis relecture du lien. Un lien retiré ou un devis qui n'est
\* plus en brouillon fait échouer la transaction sans rien écrire.
ClientLocks == \E s \in ShareIds :
        /\ client = "idle"
        /\ lock = "none"
        /\ quote = "draft"
        /\ ~shares[s].revoked
        /\ lock' = "client"
        /\ client' = "locked"
        /\ clientShare' = s
        /\ UNCHANGED <<quote, lost, revisions, shares, decisions>>

\* recordAcceptance, second temps : demande de code consommée, devis draft ->
\* accepted par écriture conditionnelle, décision créée, COMMIT.
ClientCommits ==
    /\ client = "locked"
    /\ IF quote = "draft" /\ Len(decisions) < MaxDecisions
       THEN /\ quote' = "accepted"
            /\ decisions' = Append(decisions,
                   [share |-> clientShare, rev |-> shares[clientShare].rev,
                    status |-> "accepted", direct |-> FALSE])
       ELSE UNCHANGED <<quote, decisions>>
    /\ lock' = "none"
    /\ client' = "idle"
    /\ clientShare' = 0
    /\ UNCHANGED <<lost, revisions, shares>>

\* decision.server.ts orderDirect : devis draft -> accepted en une écriture
\* conditionnelle, liens retirés, décision née contresignée.
OrderDirect ==
    /\ lock = "none"
    /\ quote = "draft"
    /\ revisions >= 1
    /\ Len(decisions) < MaxDecisions
    /\ quote' = "accepted"
    /\ shares' = RevokeAll(FALSE)
    /\ decisions' = Append(decisions,
           [share |-> 0, rev |-> revisions, status |-> "signed", direct |-> TRUE])
    /\ UNCHANGED <<lost, revisions, lock, client, clientShare>>

\* decision.server.ts signDecision : accepted -> signed, écriture conditionnelle
\* sur la seule ligne QuoteDecision.
Sign == \E d \in DecisionIds :
        /\ decisions[d].status = "accepted"
        /\ decisions' = [decisions EXCEPT ![d].status = "signed"]
        /\ UNCHANGED <<quote, lost, revisions, shares, lock, client, clientShare>>

\* decision.server.ts reopenDecision : accepted -> reopened, devis rendu au
\* brouillon s'il était accepted, liens retirés.
Reopen == \E d \in DecisionIds :
        /\ lock = "none"
        /\ decisions[d].status = "accepted"
        /\ decisions' = [decisions EXCEPT ![d].status = "reopened"]
        /\ quote' = IF quote = "accepted" THEN "draft" ELSE quote
        /\ shares' = RevokeAll(FALSE)
        /\ UNCHANGED <<lost, revisions, lock, client, clientShare>>

\* decision.server.ts cancelSignedDecision : sous le verrou du devis,
\* signed -> cancelled, devis archivé, liens retirés.
Cancel == \E d \in DecisionIds :
        /\ lock = "none"
        /\ decisions[d].status = "signed"
        /\ decisions' = [decisions EXCEPT ![d].status = "cancelled"]
        /\ quote' = "archived"
        /\ shares' = RevokeAll(FALSE)
        /\ UNCHANGED <<lost, revisions, lock, client, clientShare>>

\* decision.server.ts markInvoiced : signed -> invoiced.
Invoice == \E d \in DecisionIds :
        /\ decisions[d].status = "signed"
        /\ decisions' = [decisions EXCEPT ![d].status = "invoiced"]
        /\ UNCHANGED <<quote, lost, revisions, shares, lock, client, clientShare>>

\* Rangement (quotes.server.ts) : archiveQuote, trashQuote, unarchiveQuote et
\* restoreTrashedQuote prennent le verrou du devis, relisent son statut et
\* l'écrivent dans la même transaction.
Shelve == \E op \in {"archive", "trash", "unarchive", "restore"}, withReason \in BOOLEAN :
        /\ lock = "none"
        /\ CASE op = "archive" /\ quote \in {"draft", "accepted"} ->
                  /\ quote' = "archived"
                  \* canDeclareLoss : un motif seulement sur un brouillon.
                  /\ lost' = (withReason /\ quote = "draft")
                  /\ shares' = RevokeAll(FALSE)
             [] op = "trash" /\ quote \in {"draft", "archived"} /\ ~withReason ->
                  /\ quote' = "deleted"
                  /\ UNCHANGED lost
                  /\ shares' = RevokeAll(FALSE)
             \* businessStatus : une commande en cours garde le devis accepted.
             [] op \in {"unarchive", "restore"} /\ ~withReason
                  /\ quote = IF op = "unarchive" THEN "archived" ELSE "deleted" ->
                  /\ quote' = IF LiveDecisions # {} THEN "accepted" ELSE "draft"
                  /\ lost' = FALSE
                  /\ UNCHANGED shares
             [] OTHER -> FALSE
        /\ UNCHANGED <<revisions, decisions, lock, client, clientShare>>

Next ==
    \/ Publish
    \/ CreateShare
    \/ RevokeShares
    \/ ClientLocks
    \/ ClientCommits
    \/ OrderDirect
    \/ Sign
    \/ Reopen
    \/ Cancel
    \/ Invoice
    \/ Shelve

Spec == Init /\ [][Next]_vars

-----------------------------------------------------------------------------
(* Règles. Chacune a sa phrase dans README.md.                             *)

TypeOK ==
    /\ quote \in {"draft", "accepted", "archived", "deleted"}
    /\ lost \in BOOLEAN
    /\ revisions \in 0..MaxRevisions
    /\ lock \in {"none", "client"}
    /\ client \in {"idle", "locked"}

\* Un devis n'a jamais deux commandes en cours.
OneLiveOrder == Cardinality(LiveDecisions) <= 1

\* Un devis accepted a une commande en cours ; une commande en cours vit sur
\* un devis accepted, ou rangé (archives, corbeille : restaurer le rend
\* accepted, tests/integration/archive-paid.test.ts).
QuoteFollowsOrder ==
    /\ quote = "accepted" => LiveDecisions # {}
    /\ LiveDecisions # {} => quote \in {"accepted", "archived", "deleted"}

\* Le client n'a pas signé une proposition que l'architecte a remplacée.
NoSignatureOnReplacedLink ==
    \A d \in LiveDecisions :
        ~decisions[d].direct => ~shares[decisions[d].share].replaced

\* Après un accord, le seul lien ouvert est celui que le client a signé.
OnlySignedLinkOpen ==
    quote = "accepted" =>
        \A s \in ShareIds :
            ~shares[s].revoked =>
                \E d \in LiveDecisions : decisions[d].share = s

\* Un devis perdu n'a pas de commande en cours.
LostMeansNoOrder == lost => LiveDecisions = {}

=============================================================================
