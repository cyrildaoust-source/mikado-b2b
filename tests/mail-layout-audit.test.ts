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

test("texte brut : la référence dans le pied d'une ligne, signature unique", () => {
  const { text } = renderMail(c);
  assert.ok(text.startsWith("Titre\n"));
  assert.match(text, /\n—\nMD-2026-0001 · révision R2 · Mikado Deco · Uccle, Bruxelles · shop@mikadodeco\.be$/);
  assert.equal(text.match(/Mikado Deco/g)?.length, 1);
});

test("pied d'une ligne, lisible et cliquable", () => {
  const { html } = renderMail(c);
  assert.match(html, /color:#6b6e74;[^"]*">MD-2026-0001 · révision R2 · Mikado Deco · Uccle, Bruxelles · <a href="mailto:shop@mikadodeco\.be"/);
});
