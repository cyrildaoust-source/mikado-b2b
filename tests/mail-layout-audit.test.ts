import test from "node:test";
import assert from "node:assert/strict";
import { renderMail } from "../app/services/mail-layout.server";

// Audit, constats 94, 95 et 96 : gabarit des e-mails.
const c = { preheader: "p", meta: ["MD-2026-0001 · révision R2"], title: "Titre", blocks: [] };

test("largeur fluide hors Outlook Windows, 600 px au plus", () => {
  const { html } = renderMail(c);
  const outside = html.replace(/<!--\[if mso\]>[\s\S]*?<!\[endif\]-->/g, "");
  assert.doesNotMatch(outside, /width="600"|[^-]width:600px/);
  assert.match(outside, /width:100%;max-width:600px/);
  assert.match(html, /<!--\[if mso\]><table role="presentation" width="600"/);
});

test("texte brut : même référence qu'en haut du HTML, signature unique", () => {
  const { text } = renderMail(c);
  assert.ok(text.startsWith("MD-2026-0001 · révision R2\n"));
  assert.equal(text.match(/Mikado Deco/g)?.length, 1);
});

test("pied lisible et cliquable", () => {
  const { html } = renderMail(c);
  assert.match(html, /font:14px\/1\.6[^"]*color:#6b6e74;">Mikado Deco · Uccle, Bruxelles · <a href="mailto:shop@mikadodeco\.be"/);
});
