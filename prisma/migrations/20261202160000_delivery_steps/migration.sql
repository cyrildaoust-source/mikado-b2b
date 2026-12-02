-- Suivi de commande posé par Mikado Deco, vu aussi par l'architecte
-- (Cyril, 02/12/2026) : commandé chez la marque, arrivé chez Mikado, livré.
ALTER TABLE "Conversion" ADD COLUMN "supplierOrderedAt" TIMESTAMP(3);
ALTER TABLE "Conversion" ADD COLUMN "arrivedAt" TIMESTAMP(3);
ALTER TABLE "Conversion" ADD COLUMN "deliveredAt" TIMESTAMP(3);
