import { test } from "node:test";
import assert from "node:assert/strict";
import { renderMail } from "../app/services/mail-layout.server";

const content = {
  preheader: "Il ne manque que votre contresignature.",
  meta: ["MD-2026-0014", null],
  title: "Votre proposition est acceptée.",
  lead: "Claire <b>Dubois</b> a dit oui à « Appartement Uccle ».",
  blocks: [
    { kind: "quote" as const, text: "Merci !\nÀ bientôt", by: "Claire" },
    { kind: "list" as const, items: ["Préfère Sable à Encre"] },
    { kind: "rows" as const, rows: [{ label: "Total", value: "18 450,00 € TVAC", strong: true }] },
    { kind: "button" as const, label: "Contresigner le devis", href: "https://pro.mikadodeco.be/app/quotes/14?a=1&b=2" },
    { kind: "note" as const, text: "Sans contresignature, rien n'est facturé." },
  ],
};

test("e-mail : HTML du gabarit commun, valeurs échappées", () => {
  const { html } = renderMail(content);
  assert.match(html, /^<!DOCTYPE html>/);
  assert.match(html, /MIKADO PRO/i);
  assert.match(html, /Il ne manque que votre contresignature\./);
  assert.match(html, /MD-2026-0014/);
  // Rien de ce qu'écrit une personne n'entre comme balise.
  assert.doesNotMatch(html, /<b>Dubois<\/b>/);
  assert.match(html, /Claire &lt;b&gt;Dubois&lt;\/b&gt;/);
  // Guillemets et ponctuation collés au mot ; retours à la ligne gardés.
  assert.match(html, /«&nbsp;Appartement Uccle&nbsp;»/);
  assert.match(html, /Merci&nbsp;!<br>À bientôt/);
  assert.match(html, /href="https:\/\/pro\.mikadodeco\.be\/app\/quotes\/14\?a=1&amp;b=2"/);
  // Un seul bouton, bleu Mikado (le pied ajoute le lien mailto du contact, constat 95).
  assert.equal(html.match(/<a href="https?:/g)?.length, 1);
  assert.match(html, /bgcolor="#1a3f8e"/);
  assert.match(html, /Mikado Deco · Uccle, Bruxelles/);
});

test("e-mail : version texte construite des mêmes blocs", () => {
  const { text } = renderMail(content);
  // Constat 94 : la référence du haut du HTML ouvre aussi le texte.
  assert.match(text, /^MD-2026-0014\n\nVotre proposition est acceptée\./);
  assert.match(text, /> Merci !\n> À bientôt\n— Claire/);
  assert.match(text, /- Préfère Sable à Encre/);
  assert.match(text, /Total : 18 450,00 € TVAC/);
  assert.match(text, /Contresigner le devis :\nhttps:\/\/pro\.mikadodeco\.be\/app\/quotes\/14\?a=1&b=2/);
  assert.match(text, /Mikado Deco · Uccle, Bruxelles · shop@mikadodeco\.be$/);
  assert.doesNotMatch(text, /&nbsp;/);
});
