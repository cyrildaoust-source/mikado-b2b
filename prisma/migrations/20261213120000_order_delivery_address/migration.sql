-- Adresse de livraison donnée à la commande, quand le devis n'en avait pas (Cyril, 13/12/2026).
ALTER TABLE "QuoteDecision" ADD COLUMN "deliveryAddress" TEXT;
