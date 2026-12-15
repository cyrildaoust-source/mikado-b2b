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
  // Gabarit sobre (audit du 15/12/2026) : ni capitales espacées ni « Mikado Pro » en tête.
  assert.doesNotMatch(html, /text-transform:uppercase|MIKADO PRO/);
  assert.match(html, />Mikado Deco<\/span>/);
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
  assert.match(text, /^Votre proposition est acceptée\./);
  assert.match(text, /> Merci !\n> À bientôt\n— Claire/);
  assert.match(text, /- Préfère Sable à Encre/);
  assert.match(text, /Total : 18 450,00 € TVAC/);
  assert.match(text, /Contresigner le devis :\nhttps:\/\/pro\.mikadodeco\.be\/app\/quotes\/14\?a=1&b=2/);
  assert.match(text, /MD-2026-0014 · Mikado Deco · Uccle, Bruxelles · shop@mikadodeco\.be$/);
  assert.doesNotMatch(text, /&nbsp;/);
});

// Constat 16 (audit du 15/12/2026) : un bureau signe seul, son logo en tête.
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

test("e-mail d'un bureau : nom dans le pied seulement, logo joint en image intégrée", () => {
  const sender = { name: "Atelier Vandenbroucke", email: "atelier@exemple.be", logo: PNG };
  const out = renderMail({ ...content, sender });
  assert.equal(out.html.match(/Atelier Vandenbroucke/g)?.length, 2); // alt du logo, pied
  assert.match(out.html, /<img src="cid:logo" alt="Atelier Vandenbroucke"/);
  assert.equal(out.inline?.[0].contentId, "logo");
  assert.doesNotMatch(out.html, /Mikado Deco/);
  assert.equal(out.text.match(/Atelier Vandenbroucke/g)?.length, 1);
  // Sans logo : pas d'en-tête, le nom reste dans le pied.
  const plain = renderMail({ ...content, sender: { name: "Atelier V", email: "a@b.be" } });
  assert.equal(plain.html.match(/Atelier V\b/g)?.length, 1);
  assert.equal(plain.inline, undefined);
});

test("code de signature groupé « 246 810 »", async () => {
  const { groupCode } = await import("../app/services/mail-layout.server");
  assert.equal(groupCode("246810"), "246 810");
  const out = renderMail({ preheader: "p", title: "Code", blocks: [{ kind: "code", code: "246810" }] });
  assert.match(out.html, />246&nbsp;810</);
  assert.match(out.text, /\n246 810\n/);
});

test("expéditeur : nom court du bureau, jamais coupé au milieu d'un mot", async () => {
  const { fromHeader, shortSenderName } = await import("../app/services/mail.server");
  assert.equal(
    shortSenderName("Atelier d'architecture d'intérieur Vandenbroucke, de Wouters & Associés SRL"),
    "Atelier d'architecture d'intérieur Vandenbroucke",
  );
  assert.equal(shortSenderName("Studio Lambert SRL"), "Studio Lambert");
  const long = shortSenderName("Bureau international pluridisciplinaire d'architecture et d'urbanisme durable");
  assert.ok(long.length <= 50);
  assert.ok("Bureau international pluridisciplinaire d'architecture et d'urbanisme durable".startsWith(`${long} `));
  assert.equal(fromHeader("Studio Lambert SRL", "Mikado Pro <noreply@mikadodeco.be>"), '"Studio Lambert" <noreply@mikadodeco.be>');
});
