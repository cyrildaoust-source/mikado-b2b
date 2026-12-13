-- Langue de la demande d'accès (fr, nl, en) : les réponses partent dans la
-- langue du formulaire (13/12/2026). Vide pour les demandes d'avant.
ALTER TABLE "ReferralRequest" ADD COLUMN "locale" TEXT NOT NULL DEFAULT '';
