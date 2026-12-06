-- Une seule décision active par révision (audit, constat 71). Index partiel,
-- additif. Si la base contient déjà deux décisions actives sur une même
-- révision, la migration échoue sans rien modifier : les rapprocher à la main
-- d'abord (requête de contrôle dans docs/audit-100/reprise.md).
CREATE UNIQUE INDEX "QuoteDecision_one_active_per_revision"
  ON "QuoteDecision"("revisionId") WHERE "status" <> 'reopened';
