import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import { withAcceptance } from "../app/domain/acceptance-pdf";

test("PDF signé : page d'acceptation ajoutée après le devis, accents et euro compris", async () => {
  const base = await PDFDocument.create();
  base.addPage();
  base.addPage();
  const bytes = await withAcceptance(await base.save(), {
    number: "MD-2026-0001",
    version: 1,
    clientFirstName: "Hélène",
    clientLastName: "Dupré",
    acceptedAt: new Date("2026-12-01T09:15:00Z"),
    acceptedIp: "203.0.113.7",
    termsAccepted: true,
    firmOrder: true,
    remark: "Livraison après le 15 — merci ✓",
    net: 105000,
    tax: 22050,
    gross: 127050,
    architectName: null,
    architectSignedAt: null,
  });
  const out = await PDFDocument.load(bytes);
  // Bon accepté, page des signatures, puis les deux pages de la proposition.
  assert.equal(out.getPageCount(), 4);
});

// Constat 6 (audit du 15/12/2026) : signatures côte à côte sur la dernière
// page du bon, adresse saisie, journal en annexe, rien hors de la page.
test("PDF signé : bureau au nom long, adresse saisie, virement et journal", async () => {
  const base = await PDFDocument.create();
  base.addPage();
  const pdfLib = await import("pdf-lib");
  const drawn: { text: string; x: number; size: number; page: number }[] = [];
  const orig = pdfLib.PDFPage.prototype.drawText;
  // SAFETY: l'enveloppe garde la signature de drawText et lui passe ses options telles quelles.
  pdfLib.PDFPage.prototype.drawText = function (this: import("pdf-lib").PDFPage, text: string, o?: { x?: number; size?: number; font?: { widthOfTextAtSize(t: string, s: number): number } }) {
    const w = o?.font ? o.font.widthOfTextAtSize(text, o.size ?? 12) : 0;
    assert.ok((o?.x ?? 0) + w <= this.getWidth() - 40, `hors page : ${text}`);
    drawn.push({ text, x: o?.x ?? 0, size: o?.size ?? 12, page: 0 });
    // SAFETY: o est l'objet d'options reçu par drawText, rendu sans changement.
    return orig.call(this, text, o as never);
  } as typeof orig;
  try {
    const bytes = await withAcceptance(await base.save(), {
      number: "AAI-2026-0002",
      version: 2,
      clientFirstName: "Anne-Sophie",
      clientLastName: "Van den Eynde-Schellekens de Liedekerke",
      acceptedAt: new Date("2026-12-15T00:08:00Z"),
      acceptedIp: "203.0.113.7",
      termsAccepted: true,
      firmOrder: true,
      remark: "",
      net: 100800,
      tax: 21168,
      gross: 121968,
      architectName: "Marie-Christine Vandenbroucke-de Wouters d'Oplinter",
      architectSignedAt: new Date("2026-12-15T00:10:00Z"),
      seller: { name: "Atelier d'architecture d'intérieur Vandenbroucke, de Wouters & Associés SRL", address: "", email: "", website: "", vat: "", kind: "firm" },
      delivery: ["Avenue Louise 54", "1050 Ixelles", "Belgique"],
      payment: { label: "Acompte · 40 %", amount: 48787, name: "Atelier Vandenbroucke", iban: "BE68 5390 0754 7034", reference: "+++000/0000/00101+++" },
      requestedAt: new Date("2026-12-15T00:07:00Z"),
      confirmedEmail: "anne@exemple.be",
      shared: true,
    });
    const out = await PDFDocument.load(bytes);
    assert.equal(out.getPageCount(), 3);
  } finally {
    pdfLib.PDFPage.prototype.drawText = orig;
  }
  const all = drawn.map((d) => d.text).join("\n");
  assert.match(all, /Avenue Louise 54/);
  assert.match(all, /\+\+\+000\/0000\/00101\+\+\+/);
  assert.match(all, /Annexe : journal de signature/);
  assert.match(all, /Code envoyé à : an•••@exemple\.be/);
  assert.doesNotMatch(all, /203\.0\.113\.7/);
  assert.doesNotMatch(all, /Adresse à confirmer/);
});

test("commande directe : page « Commande directe » avec le montant au prix pro", async () => {
  const base = await PDFDocument.create();
  base.addPage();
  const bytes = await withAcceptance(await base.save(), {
    number: "MD-2026-0002",
    version: 2,
    clientFirstName: "Anne",
    clientLastName: "Lambert",
    acceptedAt: new Date("2026-12-03T09:15:00Z"),
    acceptedIp: "",
    termsAccepted: true,
    firmOrder: true,
    remark: "Chantier Lambert, rue de l'Étang",
    net: 105000,
    tax: 22050,
    gross: 127050,
    architectName: "Anne Lambert",
    architectSignedAt: new Date("2026-12-03T09:15:00Z"),
    direct: true,
    billing: JSON.stringify({ kind: "architect", net: 94500, tax: 19845, gross: 114345 }),
  });
  const out = await PDFDocument.load(bytes);
  assert.equal(out.getPageCount(), 2);
});
