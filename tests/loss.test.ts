import test from "node:test";
import assert from "node:assert/strict";
import {
  LOSS_NOTE_MAX,
  LOSS_REASONS,
  archiveLoss,
  canDeclareLoss,
  isLossReason,
  lossCounts,
  lossLabel,
  readLoss,
} from "../app/domain/loss";

const form = (o: Record<string, string>) => ({ get: (k: string) => o[k] ?? null });

test("devis perdu : motif lu dans le formulaire d'archivage", () => {
  assert.deepEqual(readLoss(form({})), { reason: null, note: "" });
  assert.deepEqual(readLoss(form({ lossReason: "inconnu", lossNote: "x" })), {
    reason: null,
    note: "",
  });
  assert.deepEqual(readLoss(form({ lossReason: "price", lossNote: "  site   allemand " })), {
    reason: "price",
    note: "site allemand",
  });
  const long = readLoss(form({ lossReason: "other", lossNote: "a".repeat(500) }));
  assert.equal(long.note.length, LOSS_NOTE_MAX);
});

test("devis perdu : seul un devis en cours se déclare perdu", () => {
  assert.equal(canDeclareLoss("draft"), true);
  for (const s of ["accepted", "converted", "archived", "deleted"])
    assert.equal(canDeclareLoss(s), false);
});

test("devis perdu : compte des motifs, dans l'ordre de la liste", () => {
  const at = new Date("2026-12-10T10:00:00Z");
  const old = new Date("2026-10-01T10:00:00Z");
  const rows = [
    { reason: "price", at },
    { reason: "price", at: old },
    { reason: "billing", at },
    { reason: "bidon", at },
    { reason: null, at },
  ];
  const all = lossCounts(rows);
  assert.equal(all.total, 3);
  assert.deepEqual(
    all.reasons.map((r) => r.key),
    LOSS_REASONS.map((r) => r.key),
  );
  assert.equal(all.reasons.find((r) => r.key === "price")!.count, 2);
  assert.equal(all.reasons.find((r) => r.key === "delay")!.count, 0);
  const recent = lossCounts(rows, new Date("2026-12-01T00:00:00Z"));
  assert.equal(recent.total, 2);
  assert.equal(recent.reasons.find((r) => r.key === "billing")!.share, 0.5);
  assert.equal(isLossReason("delay"), true);
  assert.equal(lossLabel("brand"), "Marque ou produit absent du catalogue");
  assert.equal(lossLabel(null), "");
});

// Constat 23 : le motif de l'archivage décide seul du devis perdu.
test("archivage : seul le motif « perdu » pose une raison", () => {
  assert.deepEqual(archiveLoss(form({})), { reason: null, note: "" });
  assert.deepEqual(archiveLoss(form({ motive: "done", lossReason: "price", lossNote: "x" })), {
    reason: null,
    note: "",
  });
  assert.deepEqual(archiveLoss(form({ motive: "lost", lossReason: "delay", lossNote: " trop long " })), {
    reason: "delay",
    note: "trop long",
  });
  // « Perdu » sans raison choisie : compté en « autre raison ».
  assert.deepEqual(archiveLoss(form({ motive: "lost" })), { reason: "other", note: "" });
});
