import { test } from "node:test";
import assert from "node:assert/strict";
import { quoteChoices } from "../app/domain/add-target";

const recent = Array.from({ length: 30 }, (_, i) => ({
  id: 30 - i,
  title: "Maison de ville",
  customer: i === 29 ? "François Lebœuf" : "Client",
  number: `DEV-2026-${String(30 - i).padStart(4, "0")}`,
}));

test("choix du devis : cible en tête, autres par récence, sans doublon", () => {
  const active = recent[14];
  const ordered = quoteChoices(recent, active);
  assert.deepEqual(ordered[0], active);
  assert.deepEqual(
    ordered.slice(1),
    recent.filter((q) => q.id !== active.id),
  );
  assert.equal(quoteChoices(recent, null)[0].id, 30);
});

test("choix du devis : le dernier projet se retrouve par client, numéro ou plusieurs mots", () => {
  for (const search of ["Francois", "  Leboeuf  ", "dev 2026 0001", "0001 ville fran"]) {
    assert.deepEqual(quoteChoices(recent, recent[0], search), [recent[29]]);
  }
  assert.deepEqual(quoteChoices(recent, recent[0], "introuvable"), []);
});

test("choix du devis : une cible plus ancienne reste accessible, sans les détails du devis", () => {
  const older = { id: 31, title: "Château", customer: "", number: null };
  const panel = { ...older, total: 2200, sections: [{ title: "Bureau" }] };
  assert.deepEqual(quoteChoices(recent, panel, "chateau"), [older]);
});
