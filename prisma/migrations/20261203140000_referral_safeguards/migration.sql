-- Protections du parrainage (Cyril, 03/12/2026) : paiement et avoir notés sur
-- la décision, relevés figés et leurs lignes.
ALTER TABLE "QuoteDecision" ADD COLUMN "paidAt" TIMESTAMP(3);
ALTER TABLE "QuoteDecision" ADD COLUMN "paidById" INTEGER;
ALTER TABLE "QuoteDecision" ADD COLUMN "creditedMerchandise" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "QuoteDecision" ADD COLUMN "creditedAt" TIMESTAMP(3);

CREATE TABLE "ReferralStatement" (
    "id" SERIAL NOT NULL,
    "number" TEXT NOT NULL,
    "referrerId" INTEGER NOT NULL,
    "until" TIMESTAMP(3) NOT NULL,
    "total" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" INTEGER,
    "settledAt" TIMESTAMP(3),
    "settledById" INTEGER,
    "settlement" TEXT NOT NULL DEFAULT '',
    CONSTRAINT "ReferralStatement_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ReferralStatement_number_key" ON "ReferralStatement"("number");
CREATE INDEX "ReferralStatement_referrerId_idx" ON "ReferralStatement"("referrerId");
ALTER TABLE "ReferralStatement" ADD CONSTRAINT "ReferralStatement_referrerId_fkey" FOREIGN KEY ("referrerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "ReferralStatementLine" (
    "id" SERIAL NOT NULL,
    "statementId" INTEGER NOT NULL,
    "decisionId" INTEGER NOT NULL,
    "quoteId" INTEGER NOT NULL,
    "filleulId" INTEGER NOT NULL,
    "merchandise" INTEGER NOT NULL,
    "commission" INTEGER NOT NULL,
    CONSTRAINT "ReferralStatementLine_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ReferralStatementLine_statementId_decisionId_key" ON "ReferralStatementLine"("statementId", "decisionId");
CREATE INDEX "ReferralStatementLine_decisionId_idx" ON "ReferralStatementLine"("decisionId");
ALTER TABLE "ReferralStatementLine" ADD CONSTRAINT "ReferralStatementLine_statementId_fkey" FOREIGN KEY ("statementId") REFERENCES "ReferralStatement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Un relevé réglé ne se modifie plus : ni son montant, ni ses lignes.
CREATE FUNCTION "referral_statement_frozen"() RETURNS trigger AS $$
BEGIN
  IF TG_TABLE_NAME = 'ReferralStatement' THEN
    IF TG_OP = 'DELETE' THEN
      RAISE EXCEPTION 'Un relevé de parrainage ne se supprime pas.';
    END IF;
    IF NEW."total" <> OLD."total" OR NEW."referrerId" <> OLD."referrerId"
       OR NEW."until" <> OLD."until" OR NEW."number" <> OLD."number" THEN
      RAISE EXCEPTION 'Un relevé de parrainage est figé.';
    END IF;
    IF OLD."settledAt" IS NOT NULL THEN
      RAISE EXCEPTION 'Ce relevé est déjà réglé.';
    END IF;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Les lignes d''un relevé de parrainage sont figées.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "ReferralStatement_frozen" BEFORE UPDATE OR DELETE ON "ReferralStatement"
  FOR EACH ROW EXECUTE FUNCTION "referral_statement_frozen"();
CREATE TRIGGER "ReferralStatementLine_frozen" BEFORE UPDATE OR DELETE ON "ReferralStatementLine"
  FOR EACH ROW EXECUTE FUNCTION "referral_statement_frozen"();
