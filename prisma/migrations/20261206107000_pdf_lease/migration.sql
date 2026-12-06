-- Constat 80 : rendu du PDF réservé par révision, partagé entre instances.
ALTER TABLE "Revision" ADD COLUMN "pdfRenderStartedAt" TIMESTAMP(3);
ALTER TABLE "Revision" ADD COLUMN "pdfRenderError" TEXT;
ALTER TABLE "Revision" ADD COLUMN "pdfRenderAttempts" INTEGER NOT NULL DEFAULT 0;
