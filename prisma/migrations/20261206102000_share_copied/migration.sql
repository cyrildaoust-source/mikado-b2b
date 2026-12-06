-- Constat 21 : l'écran sait si le lien a été copié depuis sa création.
ALTER TABLE "QuoteShare" ADD COLUMN "copiedAt" TIMESTAMP(3);
