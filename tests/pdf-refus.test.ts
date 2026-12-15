import test from "node:test";
import assert from "node:assert/strict";
import { PdfPending } from "../app/services/pdf-lease.server";
import { translate } from "../app/i18n/core";

const failed = (error: string | null) =>
  new PdfPending({ state: "failed", startedAt: null, error, attempts: 1 } as never);

// Relecture du 15/12/2026 : un rendu raté se lit en une seule phrase, traduite.
test("refus du PDF : une seule phrase, traduite en néerlandais et en anglais", () => {
  const e = failed("Le PDF n'a pas pu être produit. Réessayez.");
  assert.equal(e.message, "Le PDF n'a pas pu être produit. Réessayez.");
  assert.equal(failed(null).message, "Le PDF n'a pas pu être produit. Réessayez.");
  for (const lang of ["nl", "en"] as const) {
    const shown = translate(lang, e.message);
    assert.notEqual(shown, e.message);
    assert.ok(!/Réessayez/.test(shown));
  }
});
