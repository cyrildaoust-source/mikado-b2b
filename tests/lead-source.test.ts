import test from "node:test";
import assert from "node:assert/strict";
import { leadInfo, leadRequest } from "../app/domain/lead-source";

test("délai : fiche, marque réglée, défaut de l'outil, inconnu", () => {
  const defaults = { HAY: "7-10 jours ouvrés" };
  assert.deepEqual(
    leadInfo({ vendor: "HAY", leadTime: "En stock" }, null, defaults),
    { kind: "product", text: "En stock" },
  );
  const on = new Date("2026-11-20T10:00:00Z");
  assert.deepEqual(
    leadInfo(
      { vendor: "HAY", leadTime: "" },
      { leadTime: "2 semaines", updatedAt: on },
      defaults,
    ),
    {
      kind: "brand",
      text: "2 semaines",
      vendor: "HAY",
      setOn: on.toISOString(),
    },
  );
  assert.deepEqual(
    leadInfo({ vendor: "HAY" }, { leadTime: null, updatedAt: on }, defaults),
    {
      kind: "brand",
      text: "7-10 jours ouvrés",
      vendor: "HAY",
      setOn: null,
    },
  );
  assert.deepEqual(leadInfo({ vendor: "Carl Hansen & Søn" }, null, defaults), {
    kind: "unknown",
  });
  assert.deepEqual(leadInfo({ vendor: "HAY" }, { leadTime: "", updatedAt: on }, defaults), {
    kind: "unknown",
  });
  const href = decodeURIComponent(leadRequest("Chaise CH24", "CH24-OAK", 6));
  assert.match(href, /6 × Chaise CH24 \(réf\. CH24-OAK\), livré sur chantier/);
});
