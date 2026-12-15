------------------------- MODULE CodeSignature -------------------------
(***************************************************************************)
(* Code de signature à 6 chiffres d'une demande d'accord                   *)
(* (app/services/acceptance-confirm.server.ts, confirmWithCode). Plusieurs *)
(* requêtes HTTP arrivent en même temps sur le même lien : chacune lit la  *)
(* demande ouverte, compare le code, puis note l'essai manqué. Le modèle   *)
(* ne suit que des codes faux : la règle porte sur le nombre de codes      *)
(* comparés. Le code faux qui ferme la demande la ferme pour toutes.       *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS Requests, CodeAttempts, MaxGuesses

VARIABLES
    attempts,  \* AcceptanceRequest.attempts
    closed,    \* expiresAt ramené à maintenant : la demande ne vaut plus
    guesses,   \* codes comparés à l'empreinte de la demande
    pc         \* étape de chaque requête : "idle" ou "compared"

vars == <<attempts, closed, guesses, pc>>

Init ==
    /\ attempts = 0
    /\ closed = FALSE
    /\ guesses = 0
    /\ pc = [r \in Requests |-> "idle"]

\* findFirst de la demande ouverte, puis réservation de l'essai en une
\* écriture conditionnelle (attempts < CODE_ATTEMPTS), puis comparaison.
Compare(r) ==
    /\ pc[r] = "idle"
    /\ ~closed
    /\ attempts < CodeAttempts
    /\ guesses < MaxGuesses
    /\ attempts' = attempts + 1
    /\ guesses' = guesses + 1
    /\ pc' = [pc EXCEPT ![r] = "compared"]
    /\ UNCHANGED closed

\* Code faux : la demande relue se ferme quand il ne reste plus d'essai
\* (left = CODE_ATTEMPTS - req.attempts <= 0).
RecordMiss(r) ==
    /\ pc[r] = "compared"
    /\ closed' = (closed \/ CodeAttempts - attempts <= 0)
    /\ pc' = [pc EXCEPT ![r] = "idle"]
    /\ UNCHANGED <<attempts, guesses>>

Next == \E r \in Requests : Compare(r) \/ RecordMiss(r)

Spec == Init /\ [][Next]_vars

\* Personne ne peut essayer plus de CODE_ATTEMPTS codes sur une demande.
AttemptsCapped == guesses <= CodeAttempts

==========================================================================
