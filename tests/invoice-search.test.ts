import test from "node:test";
import assert from "node:assert/strict";
import { invoiceMatches } from "../app/domain/invoice-search";

const row = {
  number: "AAI-2026-0101",
  project: "Maison Coghen",
  customer: "Société civile immobilière du Domaine de la Héronnière",
  client: "Anne Dupont",
  firm: "Atelier Vandenbroucke",
  architect: "Marie-Christine Vandenbroucke",
  invoiceNumber: "FAC/2026/0441",
};

test("À facturer : la recherche filtre la file par numéro, projet, client, bureau", () => {
  assert.ok(invoiceMatches(row, "Coghen"));
  assert.ok(invoiceMatches(row, "coghen"));
  assert.ok(invoiceMatches(row, "AAI-2026-0101"));
  assert.ok(invoiceMatches(row, "heronniere"));
  assert.ok(invoiceMatches(row, "Dupont"));
  assert.ok(invoiceMatches(row, "marie-christine"));
  assert.ok(invoiceMatches(row, "FAC/2026/0441"));
  assert.ok(invoiceMatches(row, ""));
  assert.ok(!invoiceMatches(row, "zzqx"));
});
