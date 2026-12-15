import { test } from "node:test";
import { productSpecs } from "../app/domain/specs";
import { demoProducts } from "../app/services/catalog.server";
import assert from "node:assert/strict";
import { formatLeadTime } from "../app/domain/dashboard";
import {
  clientLeadText,
  deliveryEstimate,
  deliveryWindow,
  leadTimeLabel,
  productLead,
  quoteDelivery,
  usualLeadTimes,
} from "../app/domain/lead-time";
import { parseLeadTime } from "../app/domain/dashboard";

test("délai publié par la marque, sinon délai habituel en estimation", () => {
  assert.equal(leadTimeLabel("4-5 semaines", "HKliving"), "Délai marque : 4–5 semaines");
  // Marque qui ne publie pas : le métachamp est ignoré, le délai habituel sert.
  assert.equal(
    leadTimeLabel("1 semaine", "Serax", undefined, "6-8 semaines"),
    "Estimation : 6–8 semaines",
  );
  // Marque qui publie, fiche sans délai : délai habituel.
  assert.equal(
    leadTimeLabel(null, "Fermob", undefined, "3-5 semaines"),
    "Estimation : 3–5 semaines",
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
  assert.equal(u.Muuto, "5–7 jours ouvrés");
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
  // 30 et 40 jours ouvrés, plus 5 à 10 jours pour l'acompte et la livraison,
  // après le vendredi 11/12/2026, fermeture de fin d'année non comptée.
  assert.equal(d.from, "2027-02-09");
  assert.equal(d.to, "2027-03-02");
  assert.equal(d.min, 35);
  assert.equal(d.max, 50);
  // Un produit sans délai connu : le client ne reçoit pas de délai chiffré.
  assert.match(clientLeadText(d), /^À confirmer/);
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

/* Règle du 05/12/2026, toujours en vigueur pour les marques qui publient leurs délais. */

test("marque qui publie ses délais : le délai de la fiche s'affiche tel quel", () => {
  assert.equal(leadTimeLabel("4-5 semaines", "Fermob"), "Délai marque : 4–5 semaines");
  assert.equal(leadTimeLabel("7-10 jours ouvrés", "HKliving"), "Délai marque : 7–10 jours ouvrés");
  assert.equal(leadTimeLabel("Sur demande", "Fermob"), "Délai marque : sur demande");
});

test("marque qui ne publie pas, sans délai habituel : rien ne s'affiche", () => {
  assert.equal(leadTimeLabel("7-10 jours ouvrés", "HAY"), null);
  assert.equal(leadTimeLabel("2-3 semaines", "Vitra"), null);
  assert.equal(leadTimeLabel("4-5 semaines", null), null);
});

test("sans délai lisible sur la fiche, rien ne s'affiche", () => {
  assert.equal(leadTimeLabel(null, "HKliving"), null);
  assert.equal(leadTimeLabel("", "HKliving"), null);
  assert.equal(leadTimeLabel("En stock", "HKliving"), null);
  assert.equal(leadTimeLabel("10-5 semaines", "Fermob"), null);
});

test("le délai quitte les caractéristiques : il est sous le prix", () => {
  const groups = productSpecs([
    { namespace: "custom", key: "lead_time", type: "single_line_text_field", value: "3 semaines", definition: { name: "Délai" } },
    { namespace: "custom", key: "designer", type: "single_line_text_field", value: "Studio", definition: { name: "Designer" } },
  ]);
  const labels = groups.flatMap((g) => g.specs.map((r) => r.label));
  assert.ok(!labels.includes("Délai"));
  assert.ok(labels.includes("Designer"));
});

test("en démonstration, certaines fiches ont un délai et d'autres non", () => {
  assert.ok(demoProducts.some((p) => p.leadTime?.startsWith("Délai marque : ")));
  assert.ok(demoProducts.some((p) => p.leadTime === null));
  // La marque fictive sans délai publié n'affiche jamais rien.
  assert.ok(demoProducts.filter((p) => p.vendor === "Atelier Nord").every((p) => p.leadTime === null));
});

test("devis de démonstration : le délai suit la référence, une fiche sans délai ne montre rien", async () => {
  const { quoteLeadTimes } = await import("../app/services/dashboard.server");
  const { emptyQuote } = await import("../app/domain/quote");
  const line = (id: string, sku: string) => ({
    id, name: id, sku, detail: "", variantId: null, image: "", qty: 1, price: 100,
    discount: 0, taxable: true, requiresShipping: true, vatRate: 21, priceConfirmed: true,
    sourcePrice: null, sourceIncludesTax: false, chargePercent: null, sourceVatRate: null,
  });
  const state = {
    ...emptyQuote(),
    groups: [
      { id: "g1", section: "Salon", sectionId: "", selected: "a", syncQty: true, items: [line("a", "DEMO-102-1")] },
      { id: "g2", section: "Salon", sectionId: "", selected: "b", syncQty: true, items: [line("b", "DEMO-101-1")] },
    ],
  };
  const out = await quoteLeadTimes(null, true, JSON.stringify(state));
  assert.equal(out.labels["DEMO-102-1"], "Délai marque : 3–4 semaines");
  assert.equal(out.labels["DEMO-101-1"], undefined);
  assert.ok(out.delivery && out.delivery.kind === "dates");
  assert.equal(out.delivery.missing, 1);
  const none = { labels: {}, leads: {}, delivery: null };
  assert.deepEqual(await quoteLeadTimes(null, false, JSON.stringify(state)), none);
  assert.deepEqual(await quoteLeadTimes(null, true, "pas du json"), none);
});

test("délai pour le client : en semaines, jamais une date", () => {
  const d = deliveryEstimate(
    [productLead(null, "Serax", "7-10 jours ouvrés")],
    new Date("2026-12-12T10:00:00Z"),
  );
  assert.equal(
    clientLeadText(d),
    "Environ 3 à 4 semaines après l'acompte, livraison comprise. Estimation selon les délais habituels des fabricants, confirmée à la commande.",
  );
  assert.match(clientLeadText(null), /^À confirmer/);
  assert.match(
    clientLeadText({ kind: "onRequest", vendor: "Fermob", missing: 0 }),
    /^À confirmer/,
  );
});

test("délai : intervalle au demi-cadratin à l'affichage, quelle que soit la saisie", () => {
  assert.equal(formatLeadTime("5-7 jours ouvrés"), "5–7 jours ouvrés");
  assert.equal(formatLeadTime(" 7 - 10  jours ouvrés"), "7–10 jours ouvrés");
  assert.equal(formatLeadTime("3–4 semaines"), "3–4 semaines");
  assert.equal(formatLeadTime("3 semaines"), "3 semaines");
  assert.equal(parseLeadTime("5-7 jours ouvrés")?.text, "5–7 jours ouvrés");
});
