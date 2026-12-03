-- Crédit de parrainage déduit des factures Mikado (Cyril, 03/12/2026).
CREATE TABLE "ReferralCreditUse" (
    "id" SERIAL NOT NULL,
    "referrerId" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "decisionId" INTEGER,
    "amount" INTEGER NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" INTEGER,
    "cancelledAt" TIMESTAMP(3),
    CONSTRAINT "ReferralCreditUse_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ReferralCreditUse_amount_check" CHECK ("amount" > 0),
    CONSTRAINT "ReferralCreditUse_kind_check" CHECK ("kind" IN ('invoice', 'payout')),
    CONSTRAINT "ReferralCreditUse_invoice_check" CHECK (("kind" = 'invoice') = ("decisionId" IS NOT NULL))
);
CREATE INDEX "ReferralCreditUse_decisionId_idx" ON "ReferralCreditUse"("decisionId");
-- Une seule utilisation active par facture ; une utilisation annulée peut être
-- remplacée (avoir partiel qui réduit le crédit).
CREATE UNIQUE INDEX "ReferralCreditUse_active_decision" ON "ReferralCreditUse"("decisionId")
  WHERE "cancelledAt" IS NULL;
CREATE INDEX "ReferralCreditUse_referrerId_idx" ON "ReferralCreditUse"("referrerId");
ALTER TABLE "ReferralCreditUse" ADD CONSTRAINT "ReferralCreditUse_referrerId_fkey" FOREIGN KEY ("referrerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Une utilisation ne se supprime ni ne se modifie ; seule l'annulation, une fois.
CREATE FUNCTION "referral_credit_frozen"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Une utilisation de crédit ne se supprime pas.';
  END IF;
  IF OLD."cancelledAt" IS NOT NULL THEN
    RAISE EXCEPTION 'Cette utilisation de crédit est déjà annulée.';
  END IF;
  IF NEW."amount" <> OLD."amount" OR NEW."referrerId" <> OLD."referrerId"
     OR NEW."kind" <> OLD."kind" OR NEW."decisionId" IS DISTINCT FROM OLD."decisionId"
     OR NEW."createdAt" <> OLD."createdAt" OR NEW."cancelledAt" IS NULL THEN
    RAISE EXCEPTION 'Une utilisation de crédit est figée.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "ReferralCreditUse_frozen" BEFORE UPDATE OR DELETE ON "ReferralCreditUse"
  FOR EACH ROW EXECUTE FUNCTION "referral_credit_frozen"();

-- Relevés déjà notés réglés avant le crédit sur facture : versés, donc déduits du solde.
INSERT INTO "ReferralCreditUse" ("referrerId", "kind", "amount", "note", "createdAt", "createdById")
SELECT "referrerId", 'payout', "total", 'Relevé ' || "number" || ' réglé : ' || "settlement",
       COALESCE("settledAt", CURRENT_TIMESTAMP), "settledById"
FROM "ReferralStatement"
WHERE "settledAt" IS NOT NULL AND "total" > 0;
