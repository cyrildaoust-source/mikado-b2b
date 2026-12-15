import test from "node:test";
import assert from "node:assert/strict";
import { toastOnPage, type Toast } from "../app/components/ui/Toast";

// Relecture du 15/12/2026 : après « X retiré du devis », quitter l'écran
// laissait « Annuler » agir sur un éditeur démonté.
test("message : il disparaît quand l'architecte change de page", () => {
  const toast: Toast = { id: 1, message: "« Canapé » retiré du devis.", undo: () => {}, path: "/app/quotes/4" };
  assert.equal(toastOnPage(toast, "/app/quotes/4"), toast);
  assert.equal(toastOnPage(toast, "/app/devis"), null);
  assert.equal(toastOnPage(null, "/app/devis"), null);
});
