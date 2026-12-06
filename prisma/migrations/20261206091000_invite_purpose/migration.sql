-- Objet du lien d'invitation (audit, constat 62). Additif : les liens existants
-- restent des activations. Les anciens liens encore ouverts d'un compte déjà
-- activé ne remplacent plus son mot de passe.
ALTER TABLE "Invite" ADD COLUMN "purpose" TEXT NOT NULL DEFAULT 'activation';
CREATE INDEX "Invite_userId_idx" ON "Invite"("userId");
