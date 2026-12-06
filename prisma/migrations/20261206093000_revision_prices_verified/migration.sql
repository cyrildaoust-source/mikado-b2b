-- Prix du catalogue relus par le serveur au moment de figer (audit, constat 66)
-- et débiteur figé à la publication (constat 68). Additif : les révisions
-- déjà figées restent NULL ; leurs prix sont revérifiés avant tout engagement
-- et leur débiteur suit le compte, comme avant.
ALTER TABLE "Revision" ADD COLUMN "pricesVerifiedAt" TIMESTAMP(3);
ALTER TABLE "Revision" ADD COLUMN "debtor" TEXT;
