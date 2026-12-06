import test from "node:test";
import assert from "node:assert/strict";
import {
  presentationBlocks,
  readPresentation,
  readPriceView,
} from "../app/domain/pro";

// Constat 13 : mode présentation, pages fermées et prix pro jamais affiché.
test("présentation : cookie, pages fermées, pages ouvertes", () => {
  assert.equal(readPresentation("a=1; presentation=1"), true);
  assert.equal(readPresentation("presentation=0"), false);
  for (const p of [
    "/app",
    "/app/",
    "/app/devis",
    "/app/compte",
    "/app/a-facturer",
    "/app/commandes",
    "/app/activite/12",
    "/app/parrainage",
    "/app/utilisateurs_/sauvegarde",
    "/app/prix-pro",
    "/app/quotes/4/export",
  ])
    assert.equal(presentationBlocks(p), true, p);
  for (const p of [
    "/app/catalogue",
    "/app/catalogue/101",
    "/app/marques",
    "/app/matieres",
    "/app/selection",
    "/app/quotes/4",
    "/app/quotes/4/moodboard",
  ])
    assert.equal(presentationBlocks(p), false, p);
  // Le choix « pro » reste lu, mais le serveur le remplace en présentation.
  assert.equal(readPriceView("prix_affiche=pro; presentation=1"), "pro");
});
