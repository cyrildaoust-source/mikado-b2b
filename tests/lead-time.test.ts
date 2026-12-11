import { test } from "node:test";
import assert from "node:assert/strict";
import {
  deliveryEstimate,
  deliveryWindow,
  leadTimeLabel,
  productLead,
  quoteDelivery,
  usualLeadTimes,
} from "../app/domain/lead-time";
import { parseLeadTime } from "../app/domain/dashboard";

test("délai publié par la marque, sinon délai habituel en estimation", () => {
  assert.equal(leadTimeLabel("4-5 semaines", "HKliving"), "Délai marque : 4-5 semaines");
  // Marque qui ne publie pas : le métachamp est ignoré, le délai habituel sert.
  assert.equal(
    leadTimeLabel("1 semaine", "Serax", undefined, "6-8 semaines"),
    "Estimation : 6-8 semaines",
  );
  // Marque qui publie, fiche sans délai : délai habituel.
  assert.equal(
    leadTimeLabel(null, "Fermob", undefined, "3-5 semaines"),
    "Estimation : 3-5 semaines",
  );
  assert.equal(leadTimeLabel(null, "Serax"), null);
  assert.equal(leadTimeLabel(null, "Serax", undefined, "bientôt"), null);
});

test("le réglage de la page Marques remplace la liste par défaut", () => {
  const u = usualLeadTimes(
    [
      { vendor: "HAY", leadTime: "3 semaines" },
      { vendor: "Muuto", leadTime: "  " },
    ],
    { HAY: "7-10 jours ouvrés", Muuto: "5-7 jours ouvrés" },
  );
  assert.equal(u.HAY, "3 semaines");
  assert.equal(u.Muuto, "5-7 jours ouvrés");
});

test("livraison estimée : délai le plus long, en jours ouvrés depuis aujourd'hui", () => {
  const today = new Date("2026-12-11T10:00:00Z"); // vendredi
  const d = deliveryEstimate(
    [
      productLead("7-10 jours ouvrés", "HKliving"),
      productLead(null, "HomeSpirit", "6-8 semaines"),
      null,
    ],
    today,
  );
  assert.ok(d && d.kind === "dates");
  assert.equal(d.vendor, "HomeSpirit");
  assert.equal(d.estimated, true);
  assert.equal(d.anyEstimated, true);
  assert.equal(d.missing, 1);
  // 30 et 40 jours ouvrés après le vendredi 11/12/2026.
  assert.equal(d.from, "2027-01-22");
  assert.equal(d.to, "2027-02-05");
});

test("« sur demande » l'emporte, rien de connu : pas d'estimation", () => {
  const today = new Date("2026-12-11T10:00:00Z");
  const d = deliveryEstimate(
    [productLead("sur demande", "Fermob"), productLead("2 semaines", "HKliving")],
    today,
  );
  assert.deepEqual(d, { kind: "onRequest", vendor: "Fermob", missing: 0 });
  assert.equal(deliveryEstimate([null, null], today), null);
});

test("à délai égal, le délai publié l'emporte sur l'estimation", () => {
  const d = deliveryEstimate(
    [productLead(null, "HAY", "3 semaines"), productLead("3 semaines", "HKliving")],
    new Date("2026-12-11T00:00:00Z"),
  );
  assert.ok(d && d.kind === "dates");
  assert.equal(d.vendor, "HKliving");
  assert.equal(d.estimated, false);
});

test("fenêtre de livraison en mots", () => {
  assert.equal(deliveryWindow("2027-01-05", "2027-01-19"), "entre le 5 et le 19 janvier 2027");
  assert.equal(deliveryWindow("2026-12-28", "2027-01-08"), "entre le 28 décembre 2026 et le 8 janvier 2027");
  assert.equal(deliveryWindow("2027-01-22", "2027-02-05"), "entre le 22 janvier et le 5 février 2027");
  assert.equal(deliveryWindow("2027-01-05", "2027-01-05"), "le 5 janvier 2027");
});

test("devis : seulement les produits retenus, une fois par variante", () => {
  const lead = (t: string, v: string) => ({ time: parseLeadTime(t)!, estimated: true, vendor: v });
  const item = (variantId: string, extra = {}) => ({
    id: variantId,
    name: variantId,
    qty: 1,
    discount: 0,
    sku: "",
    detail: "",
    variantId,
    image: "",
    price: 100,
    taxable: true,
    requiresShipping: true,
    vatRate: null,
    ...extra,
  });
  const state = {
    // Un groupe = une ligne et ses variantes proposées : seule la choisie compte.
    groups: [
      { id: "g1", selected: "a", items: [item("a"), item("x")] },
      { id: "g2", selected: "b", items: [item("b")] },
    ],
    extras: [{ ...item("c"), selected: false }],
  } as never;
  const d = quoteDelivery(
    state,
    {
      a: lead("2 semaines", "A"),
      x: lead("12 semaines", "X"),
      b: lead("3 semaines", "B"),
      c: lead("10 semaines", "C"),
    },
    new Date("2026-12-11T00:00:00Z"),
  );
  assert.ok(d && d.kind === "dates");
  assert.equal(d.vendor, "B");
});
