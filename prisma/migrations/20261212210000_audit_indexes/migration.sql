-- Audit du 12/12/2026 : index des recherches fréquentes (tâche quotidienne,
-- page publique du client, imports de la bibliothèque).
CREATE INDEX IF NOT EXISTS "QuoteDecision_status_deadline_idx" ON "QuoteDecision"("status", "deadline");
CREATE INDEX IF NOT EXISTS "QuoteDecision_shareId_idx" ON "QuoteDecision"("shareId");
CREATE INDEX IF NOT EXISTS "LibraryMaterial_remote_idx" ON "LibraryMaterial"("remote");
