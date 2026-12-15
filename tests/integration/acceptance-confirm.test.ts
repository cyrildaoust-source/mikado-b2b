import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import db from "../../app/db.server";
import { emptyQuote, lineSchema, type QuoteState } from "../../app/domain/quote";
import { createQuote } from "../../app/services/quotes.server";
import { publishQuote } from "../../app/services/conversion.server";
import { saveFirm } from "../../app/services/firm.server";
import { createShare, revokeShares } from "../../app/services/share.server";
import { setMailTransport, type Mail } from "../../app/services/mail.server";
import {
  confirmWithCode,
  pendingCode,
  requestAcceptance,
  resendCode,
} from "../../app/services/acceptance-confirm.server";
import { CODE_ATTEMPTS, MAX_REQUESTS } from "../../app/domain/acceptance-confirm";
import {
  cancelSignedDecision,
  invoiceQueue,
  signDecision,
  signPreview,
} from "../../app/services/decision.server";
import type { FormFields } from "../../app/domain/form-value";

// Constat 23, puis test complet du 14/12/2026 : l'accord ferme se signe sur la
// proposition avec un code à 6 chiffres envoyé à l'adresse du client.
// Données fictives, transport d'e-mail simulé.
const shop = `confirm-${Date.now()}.local`;
const CLIENT_EMAIL = "anne.dupont@example.test";

const line = (id: string, price: number) =>
  lineSchema.parse({ id, name: id, qty: 1, price, discount: 0, vatRate: 21, sourcePrice: price });

function state(email = CLIENT_EMAIL): QuoteState {
  const s = emptyQuote();
  return {
    ...s,
    client: "Anne Dupont",
    email,
    payment: "full",
    terms: "Comptant à la commande",
    delivery: "Livraison sous 6 semaines",
    shipping: { ...s.shipping, address1: "Rue Haute 1", city: "Bruxelles", zip: "1000" },
    groups: [
      { id: "g", section: "Salon", sectionId: "s", selected: "a", syncQty: true, items: [line("a", 100000)] },
    ],
  };
}

async function blankPdf() {
  const doc = await PDFDocument.create();
  doc.addPage();
  return Buffer.from(await doc.save());
}

async function setup(email?: string) {
  const u = await db.user.create({
    data: { email: `c-${Date.now()}-${Math.random()}@test.be`, name: "Archi Test", role: "architect" },
  });
  await saveFirm(u.id, { name: "Atelier", legalForm: "PP", address: "Rue 1", vat: "BE1", phone: "", email: "", website: "", iban: "BE68539007547034" });
  const q = await createQuote(shop, state(email), u.id);
  await publishQuote(shop, q.id, 1, null);
  await db.revision.update({
    where: { quoteId_version: { quoteId: q.id, version: 1 } },
    data: { pdfGeneratedAt: new Date(), pdf: await blankPdf() },
  });
  const { token } = await createShare(shop, q.id, 1, u.id);
  return { u, q, token };
}

const form = (extra: FormFields = {}) => ({
  firstName: "Anne",
  lastName: "Dupont",
  terms: "on",
  firm: "on",
  remark: "",
  choices: "{}",
  ...extra,
});

function mailbox() {
  const sent: Mail[] = [];
  setMailTransport(async (m) => (sent.push(m), { sent: true, id: `sim-${sent.length}` }));
  const codeOf = (m: Mail) => {
    // Code groupé par trois comme sur la page, « 246 810 » (audit du 15/12/2026).
    const hit = /(?<!\d)(\d{3}) (\d{3})(?!\d)/.exec(m.text);
    assert.ok(hit, "code dans le texte");
    assert.ok(!/\/confirmer\//.test(m.text), "plus de lien de confirmation");
    return hit[1] + hit[2];
  };
  return { sent, codeOf };
}

test("code : la demande n'engage rien, le bon code tapé sur la page enregistre l'accord", async (t) => {
  t.after(() => setMailTransport(null));
  const { q, token } = await setup();
  const box = mailbox();
  const pending = await requestAcceptance(token, form(), { ip: "203.0.113.5" });
  assert.equal(pending.sentTo, "an•••@example.test");
  assert.equal(box.sent.length, 1);
  assert.deepEqual(box.sent[0].to, [CLIENT_EMAIL]);
  // Le code reste hors de l'objet, lisible sur l'écran verrouillé (audit du 15/12/2026).
  assert.match(box.sent[0].subject, /^Votre code de signature · ATE-/);
  assert.ok(!/\d{3} ?\d{3}(?!\d)/.test(box.sent[0].subject.replace(/ATE-\d{4}-\d{4}/, "")), "pas de code dans l'objet");
  // Rien n'est engagé : le devis reste ouvert, aucune décision.
  assert.equal((await db.quote.findUniqueOrThrow({ where: { id: q.id } })).status, "draft");
  assert.equal(await db.quoteDecision.count({ where: { quoteId: q.id } }), 0);
  // La page rouverte attend le code.
  const share = await db.quoteShare.findFirstOrThrow({ where: { quoteId: q.id, revokedAt: null } });
  assert.equal((await pendingCode(share.id))?.sentTo, "an•••@example.test");

  const code = box.codeOf(box.sent[0]);
  const d = await confirmWithCode(token, `${code.slice(0, 3)} ${code.slice(3)}`, { ip: "198.51.100.7" });
  assert.equal(d.confirmedEmail, CLIENT_EMAIL);
  assert.ok(d.requestedAt);
  assert.equal(d.clientFirstName, "Anne");
  const receipt = box.sent.find((m) => /Votre accord est enregistré/.test(m.subject));
  assert.ok(receipt, "reçu envoyé au client");
  assert.deepEqual(receipt.to, [CLIENT_EMAIL]);
  assert.equal((await db.quote.findUniqueOrThrow({ where: { id: q.id } })).status, "accepted");
  const log = await db.auditLog.findMany({ where: { ref: String(q.id), kind: { startsWith: "accept." } } });
  assert.deepEqual(log.map((l) => l.kind).sort(), ["accept.confirmed", "accept.request"]);
  for (const l of log) assert.ok(!/Anne|example\.test|\d{6}/.test(l.detail));
  assert.equal(await pendingCode(share.id), null);

  // Réutilisé : refusé, un seul accord.
  await assert.rejects(() => confirmWithCode(token, code));
  assert.equal(await db.quoteDecision.count({ where: { quoteId: q.id } }), 1);
});

test("code : un tiers qui a le lien de la proposition ne peut ni engager ni bloquer le client", async (t) => {
  t.after(() => setMailTransport(null));
  const { q, token } = await setup();
  const box = mailbox();
  // Le tiers remplit le formulaire : le code part chez le client, pas chez lui.
  await requestAcceptance(token, form({ firstName: "Anne", lastName: "Test" }));
  assert.deepEqual(box.sent[0].to, [CLIENT_EMAIL]);
  const first = box.codeOf(box.sent[0]);
  const wrong = first === "000000" ? "000001" : "000000";
  await assert.rejects(() => confirmWithCode(token, wrong), /ne correspond pas/);
  await assert.rejects(() => confirmWithCode(token, "12345"), /6 chiffres/);
  // Le vrai client refait sa demande : le code du tiers ne vaut plus.
  await requestAcceptance(token, form());
  const second = box.codeOf(box.sent[1]);
  if (first !== second) await assert.rejects(() => confirmWithCode(token, first), /ne correspond pas/);
  const d = await confirmWithCode(token, second);
  assert.equal(d.clientLastName, "Dupont");
  assert.equal(await db.quoteDecision.count({ where: { quoteId: q.id } }), 1);
});

test("code : essais comptés, renvoi, code d'une autre proposition, expiré, nouvelle version", async (t) => {
  t.after(() => setMailTransport(null));
  const a = await setup();
  const b = await setup();
  const box = mailbox();
  await requestAcceptance(a.token, form());
  const codeA = box.codeOf(box.sent[0]);
  // Le code de A ne vaut rien sur le lien de B.
  await assert.rejects(() => confirmWithCode(b.token, codeA), /expiré/);

  // Trop d'essais : la demande se ferme, même le bon code est refusé.
  const wrong = codeA === "000000" ? "000001" : "000000";
  for (let i = 1; i < CODE_ATTEMPTS; i++)
    await assert.rejects(() => confirmWithCode(a.token, wrong), /ne correspond pas/);
  await assert.rejects(() => confirmWithCode(a.token, wrong), /Trop d’essais/);
  await assert.rejects(() => confirmWithCode(a.token, codeA), /expiré/);

  // « Renvoyer un code » : même saisie, nouveau code, à la même adresse.
  await resendCode(a.token);
  assert.equal(box.sent.length, 2);
  assert.deepEqual(box.sent[1].to, [CLIENT_EMAIL]);
  const again = box.codeOf(box.sent[1]);

  // Expiré.
  await db.acceptanceRequest.updateMany({
    where: { quoteId: a.q.id },
    data: { expiresAt: new Date(Date.now() - 1000) },
  });
  await assert.rejects(() => confirmWithCode(a.token, again), /expiré/);

  // Nouvelle version : l'architecte remplace le lien, l'ancienne demande ne vaut plus.
  await requestAcceptance(a.token, form());
  const fresh = box.codeOf(box.sent[2]);
  await revokeShares(shop, a.q.id);
  await createShare(shop, a.q.id, 1, a.u.id);
  await assert.rejects(() => confirmWithCode(a.token, fresh), /Lien périmé/);
  assert.equal(await db.quoteDecision.count({ where: { quoteId: a.q.id } }), 0);
});

test("constat 23 : quota d'envois, panne d'envoi, proposition sans adresse du client", async (t) => {
  t.after(() => setMailTransport(null));
  const { q, token } = await setup();
  const box = mailbox();
  for (let i = 0; i < MAX_REQUESTS; i++) await requestAcceptance(token, form());
  await assert.rejects(() => requestAcceptance(token, form()), /Trop de demandes/);
  assert.equal(box.sent.length, MAX_REQUESTS);
  assert.equal(await db.auditLog.count({ where: { ref: String(q.id), kind: "accept.request.limited" } }), 1);

  // Panne : la demande est close, le client est prévenu.
  const other = await setup();
  setMailTransport(async () => ({ sent: false, reason: "network" }));
  await assert.rejects(() => requestAcceptance(other.token, form()), /Envoi impossible/);
  const req = await db.acceptanceRequest.findFirstOrThrow({ where: { quoteId: other.q.id } });
  assert.ok(req.usedAt, "demande close après l'échec");

  // Sans adresse : pas d'accord ferme en ligne, et le formulaire le dit.
  const bare = await setup("");
  await assert.rejects(() => requestAcceptance(bare.token, form()), /adresse e-mail ne figure pas/);
  assert.equal(await db.acceptanceRequest.count({ where: { quoteId: bare.q.id } }), 0);

  // Les contrôles de l'accord restent en tête : cases non cochées refusées avant tout envoi.
  const third = await setup();
  const box2 = mailbox();
  await assert.rejects(() => requestAcceptance(third.token, form({ firm: "" })), /commande ferme/);
  assert.equal(box2.sent.length, 0);
});

test("commande d'essai : Mikado l'annule avant facture, le devis est archivé", async (t) => {
  t.after(() => setMailTransport(null));
  const { u, q, token } = await setup();
  const box = mailbox();
  await requestAcceptance(token, form());
  await confirmWithCode(token, box.codeOf(box.sent[0]));
  const archi = { id: u.id, role: "architect", name: u.name };
  await signDecision(shop, q.id, archi, {
    name: "Archi",
    confirm: "on",
    seal: (await signPreview(shop, q.id, archi))?.seal ?? "",
  });
  const d = await db.quoteDecision.findFirstOrThrow({ where: { quoteId: q.id } });
  assert.equal(d.status, "signed");
  await assert.rejects(() => cancelSignedDecision("autre.local", d.id, null, "Essai"), /introuvable/);
  await assert.rejects(() => cancelSignedDecision(shop, d.id, null, " "), /raison/);
  await cancelSignedDecision(shop, d.id, null, "Commande d'essai");
  const after = await db.quoteDecision.findUniqueOrThrow({ where: { id: d.id } });
  assert.equal(after.status, "cancelled");
  assert.equal(after.cancelReason, "Commande d'essai");
  assert.equal((await db.quote.findUniqueOrThrow({ where: { id: q.id } })).status, "archived");
  assert.equal(await db.quoteShare.count({ where: { quoteId: q.id, revokedAt: null } }), 0);
  assert.ok(!(await invoiceQueue(shop)).some((r) => r.id === d.id));
  // Une seule fois.
  await assert.rejects(() => cancelSignedDecision(shop, d.id, null, "Encore"), /pas encore facturée/);
});
