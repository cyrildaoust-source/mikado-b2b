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
