import test from "node:test";
import assert from "node:assert/strict";
import { acceptedVersusCurrent, lockedReason, primaryAction } from "../app/domain/fiche-devis";

test("montant figé à l'acceptation : rien à signaler s'il concorde avec le devis", () => {
  assert.equal(acceptedVersusCurrent({ net: 1008, gross: 1219.68 }, { net: 1008, gross: 1219.68 }), null);
  // Arrondi flottant : même montant au centime.
  assert.equal(acceptedVersusCurrent({ net: 0.1 + 0.2, gross: 1 }, { net: 0.3, gross: 1 }), null);
});

test("montant figé à l'acceptation : les deux versions quand le devis a changé", () => {
  const diff = acceptedVersusCurrent({ net: 907.2, gross: 1097.71 }, { net: 1008, gross: 1219.68 });
  assert.deepEqual(diff, {
    accepted: { net: 907.2, gross: 1097.71 },
    current: { net: 1008, gross: 1219.68 },
  });
  // TVAC seul différent (taux changé) : signalé aussi.
  assert.notEqual(acceptedVersusCurrent({ net: 100, gross: 121 }, { net: 100, gross: 106 }), null);
});

test("action principale : préparer le PDF d'un brouillon, rien une fois prêt", () => {
  assert.equal(primaryAction({ status: "draft", pdfReady: false, admin: true }), "prepare");
  assert.equal(primaryAction({ status: "draft", pdfReady: true, admin: true }), null);
  assert.equal(primaryAction({ status: "draft", pdfReady: false, admin: false }), "prepare");
});

test("action principale : relancer, facturer, encaisser selon la décision (Mikado Deco)", () => {
  const base = { status: "accepted", pdfReady: true, admin: true, ownerEmail: "a@b.be" };
  const d = { status: "accepted", direct: false, late: true, paidAt: null };
  assert.equal(primaryAction({ ...base, decision: d }), "remind");
  assert.equal(primaryAction({ ...base, decision: { ...d, late: false } }), null);
  // Sans adresse de l'architecte, pas de relance possible.
  assert.equal(primaryAction({ ...base, ownerEmail: null, decision: d }), null);
  assert.equal(primaryAction({ ...base, decision: { ...d, status: "signed" } }), "invoice");
  assert.equal(primaryAction({ ...base, decision: { ...d, status: "invoiced" } }), "collect");
  assert.equal(primaryAction({ ...base, decision: { ...d, status: "invoiced", paidAt: "2026-12-01" } }), null);
});

test("action principale : l'architecte ne voit ni relance ni facturation", () => {
  const d = { status: "signed", direct: false, late: true, paidAt: null };
  assert.equal(primaryAction({ status: "accepted", pdfReady: true, admin: false, decision: d }), null);
});

test("lignes figées : bandeau pour un devis accepté ou commandé seulement", () => {
  assert.equal(lockedReason({ status: "draft", legacy: false }), null);
  assert.equal(lockedReason({ status: "accepted", legacy: false }), "accepted");
  assert.equal(lockedReason({ status: "converted", legacy: false }), "converted");
  assert.equal(lockedReason({ status: "draft", legacy: false, conversion: "complete" }), "converted");
  // Archivé, corbeille, ancien devis, commande à vérifier : déjà signalés ailleurs.
  assert.equal(lockedReason({ status: "archived", legacy: false }), null);
  assert.equal(lockedReason({ status: "accepted", legacy: true }), null);
  assert.equal(lockedReason({ status: "accepted", legacy: false, conversion: "uncertain" }), null);
});
