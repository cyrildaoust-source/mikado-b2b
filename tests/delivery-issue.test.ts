import test from "node:test";
import assert from "node:assert/strict";
import {
  ISSUE_TEXT_MAX,
  issueKindLabel,
  issueStatusLabel,
  readIssue,
  readIssueUpdate,
} from "../app/domain/delivery-issue";

const form = (o: Record<string, string>) => ({ get: (k: string) => o[k] ?? null });

test("problème à la livraison : type et description exigés", () => {
  assert.deepEqual(readIssue(form({ description: "verre fendu" })), {
    error: "Choisissez le type de problème.",
  });
  assert.deepEqual(readIssue(form({ kind: "broken", description: "ko" })), {
    error: "Décrivez le problème en quelques mots.",
  });
  assert.deepEqual(
    readIssue(form({ kind: "broken", product: "  Suspension   PH 5 ", description: " Verre fendu " })),
    { kind: "broken", product: "Suspension PH 5", description: "Verre fendu" },
  );
  const long = readIssue(form({ kind: "other", description: "x".repeat(5000) }));
  assert.ok("description" in long && long.description.length === ISSUE_TEXT_MAX);
});

test("problème à la livraison : suivi de Mikado Pro", () => {
  assert.deepEqual(readIssueUpdate(form({ status: "bidon" })), { error: "Statut inconnu." });
  assert.deepEqual(readIssueUpdate(form({ status: "resolved", response: " Verre remplacé " })), {
    status: "resolved",
    response: "Verre remplacé",
  });
  assert.equal(issueKindLabel("missing"), "Pièce manquante");
  assert.equal(issueStatusLabel("progress"), "Pris en charge par Mikado Pro");
  assert.equal(issueStatusLabel("??"), "Signalé");
});
