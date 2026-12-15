-- Une utilisation de crédit pointe une facture qui existe.
DO $$
DECLARE orphans bigint;
BEGIN
  SELECT count(*) INTO orphans
  FROM "ReferralCreditUse" u
  WHERE u."decisionId" IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM "QuoteDecision" d WHERE d."id" = u."decisionId");
  IF orphans > 0 THEN
    RAISE EXCEPTION
      'ReferralCreditUse : % utilisation(s) de crédit pointent une facture disparue. Reliez-les ou annulez-les avant de poser la clé étrangère.',
      orphans;
  END IF;
END $$;

ALTER TABLE "ReferralCreditUse" ADD CONSTRAINT "ReferralCreditUse_decisionId_fkey"
  FOREIGN KEY ("decisionId") REFERENCES "QuoteDecision"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
