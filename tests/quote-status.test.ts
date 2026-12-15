import { test } from "node:test";
import assert from "node:assert/strict";
import {
  conversionLocks,
  conversionNeedsCheck,
  conversionPending,
  currentRelease,
  isLiveDecision,
  isReleased,
  lastReleased,
  quoteEditable,
} from "../app/domain/quote-status";
import { commercialStatus } from "../app/domain/quote";
import { stage } from "../app/domain/dashboard";

const STATUSES = [null, "creating", "uncertain", "complete", "error", "cancelled"];

test("verrou de conversion : en cours, incertaine ou faite", () => {
  const locks = STATUSES.map((s) => conversionLocks(s ? { status: s } : null));
  assert.deepEqual(locks, [false, true, true, true, false, false]);
  const pending = STATUSES.map((s) => conversionPending(s ? { status: s } : null));
  assert.deepEqual(pending, [false, true, true, false, false, false]);
});

test("une commande Shopify à vérifier demande aussi une vérification", () => {
  assert.equal(conversionNeedsCheck({ status: "complete", orderStatus: "uncertain" }), true);
  assert.equal(conversionNeedsCheck({ status: "complete", orderStatus: "complete" }), false);
  assert.equal(conversionNeedsCheck({ status: "creating" }), true);
  assert.equal(conversionNeedsCheck(null), false);
});

test("seul un brouillon sans conversion qui le fige se modifie", () => {
  assert.equal(quoteEditable({ status: "draft" }), true);
  assert.equal(quoteEditable({ status: "draft", conversion: { status: "error" } }), true);
  assert.equal(quoteEditable({ status: "draft", conversion: { status: "complete" } }), false);
  for (const status of ["accepted", "converted", "archived", "deleted"])
    assert.equal(quoteEditable({ status }), false, status);
});

test("révision publiée : numéro et PDF", () => {
  const revisions = [
    { version: 3, publishedNumber: 3, pdfGeneratedAt: null },
    { version: 2, publishedNumber: 2, pdfGeneratedAt: new Date() },
    { version: 1, publishedNumber: 1, pdfGeneratedAt: new Date() },
  ];
  assert.equal(isReleased(revisions[0]), false);
  assert.equal(lastReleased(revisions)?.version, 2);
  assert.equal(currentRelease({ version: 3, revisions }), undefined);
  assert.equal(currentRelease({ version: 2, revisions })?.version, 2);
  assert.equal(isReleased({ publishedNumber: null, pdfGeneratedAt: new Date() }), false);
});

test("décision en cours : ni rouverte ni annulée", () => {
  assert.deepEqual(
    ["accepted", "signed", "invoiced", "reopened", "cancelled"].map((status) => isLiveDecision({ status })),
    [true, true, true, false, false],
  );
});

test("la liste des devis et le tableau de bord voient la même commande à vérifier", () => {
  const q = {
    status: "converted",
    version: 1,
    conversion: { status: "complete", orderStatus: "uncertain" },
    revisions: [],
  };
  assert.equal(stage(q), "check");
  assert.equal(commercialStatus(q), "À vérifier");
});
