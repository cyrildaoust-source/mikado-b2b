// Mon bureau (relecture du tour 3, 15/12/2026) : onglets au clavier, et
// message du retrait d'un fichier seulement après la réponse du serveur.
import test from "node:test";
import assert from "node:assert/strict";
import { tabKeyTarget } from "../app/lib/tabs";
import { settledOutcome } from "../app/lib/fetcher-outcome";

test("onglets : flèches en boucle, Début et Fin", () => {
  assert.equal(tabKeyTarget("ArrowRight", 0, 4), 1);
  assert.equal(tabKeyTarget("ArrowRight", 3, 4), 0);
  assert.equal(tabKeyTarget("ArrowLeft", 0, 4), 3);
  assert.equal(tabKeyTarget("ArrowLeft", 2, 4), 1);
  assert.equal(tabKeyTarget("Home", 2, 4), 0);
  assert.equal(tabKeyTarget("End", 0, 4), 3);
  assert.equal(tabKeyTarget("Enter", 1, 4), null);
  assert.equal(tabKeyTarget("ArrowDown", 1, 4), null);
});

test("retrait d'un fichier : rien tant que le serveur n'a pas répondu", () => {
  const undo = () => {};
  const pending = { done: "Logo retiré.", undo };
  assert.equal(settledOutcome("submitting", undefined, pending), null);
  assert.equal(settledOutcome("loading", { error: "x" }, pending), null);
  assert.equal(settledOutcome("idle", undefined, pending), null);
  assert.equal(settledOutcome("idle", { error: "" }, null), null, "aucun envoi en attente");
});

test("retrait d'un fichier : « Annuler » seulement si le serveur a accepté", () => {
  const undo = () => {};
  const pending = { done: "Logo retiré.", undo };
  assert.deepEqual(settledOutcome("idle", {}, pending), pending);
  assert.deepEqual(
    settledOutcome("idle", { error: "Seule la personne qui a créé le bureau modifie sa fiche." }, pending),
    { error: "Seule la personne qui a créé le bureau modifie sa fiche.", vars: undefined },
  );
});
