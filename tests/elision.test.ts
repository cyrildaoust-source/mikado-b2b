import test from "node:test";
import assert from "node:assert/strict";
import { deName, elide } from "../app/i18n/elision";
import { translate } from "../app/i18n/core";

// Constat 16 (audit du 15/12/2026) : « d'Atelier », jamais « de Atelier ».
test("élision de « de » devant un nom qui commence par une voyelle", () => {
  assert.equal(deName("Atelier Vandenbroucke"), "d’Atelier Vandenbroucke");
  assert.equal(deName("Écru Studio"), "d’Écru Studio");
  assert.equal(deName("Yves Ramon"), "d’Yves Ramon");
  assert.equal(deName("Wouters & Associés"), "de Wouters & Associés");
  assert.equal(deName("Yamaha"), "de Yamaha");
  assert.equal(deName("HAY"), "de HAY");
});

test("traduction française : « de {from} » s'élide selon la valeur", () => {
  assert.equal(
    translate("fr", "Contresignature de {from}", { from: "Atelier A" }),
    "Contresignature d’Atelier A",
  );
  assert.equal(translate("fr", "Contresignature de {from}", { from: "Studio B" }), "Contresignature de Studio B");
  assert.equal(
    translate("fr", "Proposition de {from} au nom de {who}.", { from: "Atelier A", who: "Anne Dupont" }),
    "Proposition d’Atelier A au nom d’Anne Dupont.",
  );
  // Un nombre ne s'élide pas ; le néerlandais garde son article « de ».
  assert.equal(elide("Acompte de {n} %", { n: 8 }), "Acompte de {n} %");
  assert.equal(translate("nl", "Texte de {x}", { x: "appel" }), "Texte de appel");
});
