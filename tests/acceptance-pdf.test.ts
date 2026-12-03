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
  assert.equal(out.getPageCount(), 3);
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
