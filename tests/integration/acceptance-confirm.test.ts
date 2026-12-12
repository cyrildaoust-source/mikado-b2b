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
  confirmAcceptance,
  peekConfirmation,
  requestAcceptance,
} from "../../app/services/acceptance-confirm.server";
import { MAX_REQUESTS } from "../../app/domain/acceptance-confirm";

// Constat 23 : l'accord ferme se confirme par un lien envoyé à l'adresse du
// client. Données fictives, transport d'e-mail simulé.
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
  await saveFirm(u.id, { name: "Atelier", legalForm: "PP", address: "Rue 1", vat: "BE1", phone: "", email: "", website: "" });
  const q = await createQuote(shop, state(email), u.id);
  await publishQuote(shop, q.id, 1, null);
  await db.revision.update({
    where: { quoteId_version: { quoteId: q.id, version: 1 } },
    data: { pdfGeneratedAt: new Date(), pdf: await blankPdf() },
  });
  const { token } = await createShare(shop, q.id, 1, u.id);
  return { u, q, token };
}

const form = (extra: object = {}) => ({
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
  const secretOf = (m: Mail) => {
    const hit = /\/confirmer\/([A-Za-z0-9_-]{43})/.exec(m.text);
    assert.ok(hit, "lien de confirmation dans le texte");
    return hit[1];
  };
  return { sent, secretOf };
}

test("constat 23 : la demande n'engage rien, le clic sur le lien du client enregistre l'accord", async (t) => {
  t.after(() => setMailTransport(null));
  const { q, token } = await setup();
  const box = mailbox();
  const pending = await requestAcceptance(token, form(), { ip: "203.0.113.5" });
  assert.equal(pending.sentTo, "an•••@example.test");
  assert.equal(box.sent.length, 1);
  assert.deepEqual(box.sent[0].to, [CLIENT_EMAIL]);
  assert.match(box.sent[0].subject, /Confirmez votre accord/);
  // Rien n'est engagé : le devis reste ouvert, aucune décision.
  assert.equal((await db.quote.findUniqueOrThrow({ where: { id: q.id } })).status, "draft");
  assert.equal(await db.quoteDecision.count({ where: { quoteId: q.id } }), 0);

  const secret = box.secretOf(box.sent[0]);
  // Ouvrir la page (antivirus, aperçu) ne confirme rien.
  const peek = await peekConfirmation(token, secret);
  assert.equal(peek.status, "ready");
  assert.equal(await db.quoteDecision.count({ where: { quoteId: q.id } }), 0);

  const d = await confirmAcceptance(token, secret, { ip: "198.51.100.7" });
  assert.equal(d.confirmedEmail, CLIENT_EMAIL);
  assert.ok(d.requestedAt);
  assert.equal(d.clientFirstName, "Anne");
  // Puis le reçu habituel au client, à la même adresse.
  const receipt = box.sent.find((m) => /Votre accord est enregistré/.test(m.subject));
  assert.ok(receipt, "reçu envoyé au client");
  assert.deepEqual(receipt.to, [CLIENT_EMAIL]);
  assert.equal((await db.quote.findUniqueOrThrow({ where: { id: q.id } })).status, "accepted");
  const log = await db.auditLog.findMany({ where: { ref: String(q.id), kind: { startsWith: "accept." } } });
  assert.deepEqual(log.map((l) => l.kind).sort(), ["accept.confirmed", "accept.request"]);
  // Le journal ne porte ni nom ni adresse.
  for (const l of log) assert.ok(!/Anne|example\.test/.test(l.detail));

  // Réutilisé : refusé, et la page le dit.
  await assert.rejects(() => confirmAcceptance(token, secret), /déjà/);
  assert.equal((await peekConfirmation(token, secret)).status, "used");
});

test("constat 23 : un tiers qui a le lien de la proposition ne peut ni engager ni bloquer le client", async (t) => {
  t.after(() => setMailTransport(null));
  const { q, token } = await setup();
  const box = mailbox();
  // Le tiers remplit le formulaire avec un autre nom : le lien part chez le client, pas chez lui.
  await requestAcceptance(token, form({ firstName: "Anne", lastName: "Test" }));
  assert.deepEqual(box.sent[0].to, [CLIENT_EMAIL]);
  // Sans ce message, il n'a rien : un secret inventé ou mal formé est refusé.
  await assert.rejects(() => confirmAcceptance(token, "x".repeat(43)), /pas valable/);
  await assert.rejects(() => confirmAcceptance(token, "court"), /pas valable/);
  assert.equal((await peekConfirmation(token, "x".repeat(43))).status, "invalid");
  // Le vrai client fait sa propre demande et la confirme : la demande du tiers ne bloque rien.
  await requestAcceptance(token, form());
  // Audit du 12/12/2026 : une seule demande ouverte par lien, la plus récente.
  // L'e-mail du tiers ne peut plus être cliqué par erreur par le client.
  assert.equal((await peekConfirmation(token, box.secretOf(box.sent[0]))).status, "expired");
  const d = await confirmAcceptance(token, box.secretOf(box.sent[1]));
  assert.equal(d.clientLastName, "Dupont");
  // La demande du tiers, même suivie plus tard par le client, ne crée pas un second accord.
  // (Depuis le 12/12/2026, elle a expiré dès la demande du client.)
  await assert.rejects(() => confirmAcceptance(token, box.secretOf(box.sent[0])), /expiré/);
  assert.equal(await db.quoteDecision.count({ where: { quoteId: q.id } }), 1);
});

test("constat 23 : lien d'une autre proposition, lien expiré, nouvelle version", async (t) => {
  t.after(() => setMailTransport(null));
  const a = await setup();
  const b = await setup();
  const box = mailbox();
  await requestAcceptance(a.token, form());
  const secretA = box.secretOf(box.sent[0]);
  // Secret de A présenté sur le lien de B.
  await assert.rejects(() => confirmAcceptance(b.token, secretA), /pas valable/);
  assert.equal((await peekConfirmation(b.token, secretA)).status, "invalid");

  // Expiré.
  await db.acceptanceRequest.updateMany({
    where: { quoteId: a.q.id },
    data: { expiresAt: new Date(Date.now() - 1000) },
  });
  assert.equal((await peekConfirmation(a.token, secretA)).status, "expired");
  await assert.rejects(() => confirmAcceptance(a.token, secretA), /expiré/);

  // Nouvelle version : l'architecte remplace le lien, l'ancienne demande ne vaut plus.
  await requestAcceptance(a.token, form());
  const fresh = box.secretOf(box.sent[1]);
  await revokeShares(shop, a.q.id);
  await createShare(shop, a.q.id, 1, a.u.id);
  assert.equal((await peekConfirmation(a.token, fresh)).status, "closed");
  await assert.rejects(() => confirmAcceptance(a.token, fresh), /plus valable/);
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
  await assert.rejects(() => requestAcceptance(other.token, form()), /n'a pas pu partir/);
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
