import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import { emptyQuote, lineSchema, setDeliveryFee, type QuoteState } from "../../app/domain/quote";
import { createQuote } from "../../app/services/quotes.server";
import { publishQuote } from "../../app/services/conversion.server";
import { saveFirm } from "../../app/services/firm.server";
import { createShare } from "../../app/services/share.server";
import { acceptedHistory, architectStatus } from "../../app/services/classes.server";
import { setMailTransport, type Mail } from "../../app/services/mail.server";
import {
  acceptProposal,
  currentDecision,
  invoiceQueue,
  markInvoiced,
  orderDirect,
  remindOverdue,
  reopenDecision,
  signDecision,
  signPreview,
  decisionForShare,
} from "../../app/services/decision.server";
import type { Line } from "../../app/domain/quote";
import type { FormFields } from "../../app/domain/form-value";
import type { JsonInputObject } from "../../app/domain/json-tree";

const shop = `decision-${Date.now()}.local`;
/** Empreinte du montant affiché avant la contresignature (constat 33). */
const sealOf = async (quoteId: number, actor: { id: number; role: string; name: string } | null) =>
  (await signPreview(shop, quoteId, actor))?.seal ?? "";
const line = (id: string, price: number, extra: Partial<Line> = {}) =>
  lineSchema.parse({ id, name: id, qty: 1, price, discount: 0, vatRate: 21, sourcePrice: price, ...extra });

function state(): QuoteState {
  let s = emptyQuote();
  s.client = "Anne Dupont";
  // Conditions essentielles fixées : l'offre peut être acceptée ferme (constat 29).
  s = { ...s, payment: "full", terms: "Comptant à la commande", delivery: "Livraison sous 6 semaines",
    shipping: { ...s.shipping, address1: "Rue Haute 1", city: "Bruxelles", zip: "1000" } };
  s.groups = [
    { id: "g", section: "Salon", sectionId: "s", selected: "a", syncQty: true,
      // Remise client de l'architecte sur la ligne a : sans effet sur la facture Mikado.
      items: [line("a", 100000, { discount: 10 }), line("b", 80000)] },
  ];
  s.extras = [{ ...line("opt", 20000), selected: false, parent: "g" }];
  return setDeliveryFee(s, true, "liv", 5);
}

async function setup() {
  const u = await db.user.create({
    data: { email: `d-${Date.now()}-${Math.random()}@test.be`, name: "Archi Test", role: "architect" },
  });
  await saveFirm(u.id, { name: "Atelier", legalForm: "PP", address: "Rue 1", vat: "BE1", phone: "", email: "", website: "", iban: "BE68539007547034" });
  const q = await createQuote(shop, state(), u.id);
  await publishQuote(shop, q.id, 1, null);
  await db.revision.update({
    where: { quoteId_version: { quoteId: q.id, version: 1 } },
    data: { pdfGeneratedAt: new Date(), pdf: Buffer.from("pdf") },
  });
  const { token } = await createShare(shop, q.id, 1, u.id);
  return { u, q, token };
}

const form = (choices: JsonInputObject, extra: FormFields = {}) => ({
  firstName: "Anne",
  lastName: "Dupont",
  terms: "on",
  firm: "on",
  remark: "",
  choices: JSON.stringify(choices),
  ...extra,
});

test("acceptation : montants refaits côté serveur, première décision seulement", async () => {
  const { u, q, token } = await setup();
  await assert.rejects(() => acceptProposal(token, form({}, { terms: "" })), /conditions générales/);
  await assert.rejects(() => acceptProposal(token, form({}, { firm: "" })), /commande ferme/);
  const d = await acceptProposal(token, form({ groups: { g: "b" }, options: { opt: true, liv: false } }));
  // 800 + 200 option + 5 % de 1 000 = 1 050 HTVA ; la livraison ne se décoche pas.
  assert.equal(d.net, 105000);
  assert.equal(d.gross, 127050);
  // Les deux cases cochées sont gardées avec l'heure de l'accord.
  assert.equal(d.termsAccepted, true);
  assert.equal(d.firmOrder, true);
  assert.equal((await db.quote.findUniqueOrThrow({ where: { id: q.id } })).status, "accepted");
  await assert.rejects(() => acceptProposal(token, form({})), /déjà reçu une réponse/);

  // Mikado Deco ne signe pas à la place de l'architecte.
  await assert.rejects(
    () => signDecision(shop, q.id, { id: 999999, role: "admin", name: "Mikado" }, { name: "Mikado", confirm: "on" }),
    /Seul l'architecte/,
  );
  const me = { id: u.id, role: "architect", name: "Archi Test" };
  await signDecision(shop, q.id, me, { name: "Archi Test", confirm: "on", seal: await sealOf(q.id, me) });
  const st = await architectStatus(shop, u.id);
  const discount = st?.current?.discount ?? 0;
  const row = (await invoiceQueue(shop)).find((r) => r.quoteId === q.id)!;
  assert.equal(row.status, "signed");
  // Prix public de la marchandise retenue (800 + 200) moins la classe, livraison 5 % du prix pro.
  const pro = Math.round((100000 * (100 - discount)) / 100);
  assert.equal(row.billing?.merchandisePublic, 100000);
  assert.equal(row.billing?.merchandisePro, pro);
  assert.equal(row.billing?.net, pro + Math.round(pro * 0.05));
  await assert.rejects(() => reopenDecision(shop, q.id, me), /contresignée/);

  // Commande créée : la classe compte la marchandise facturée au prix pro,
  // ni le prix du client final ni la livraison (Cyril, 02/12/2026).
  const conversion = { version: 1, status: "complete", preview: "{}", acceptedAt: new Date() };
  await db.quote.update({
    where: { id: q.id },
    data: {
      status: "converted",
      conversion: { upsert: { create: conversion, update: conversion } },
    },
  });
  assert.deepEqual(
    (await acceptedHistory(shop, u.id)).get(u.id)?.map((a) => a.amount),
    [pro],
  );

  await assert.rejects(() => markInvoiced(shop, row.id, null, ""), /échéance/);
  await markInvoiced(shop, row.id, null, "2027-01-15");
  assert.equal((await currentDecision(q.id))?.status, "invoiced");
  await assert.rejects(() => markInvoiced(shop, row.id, null, "2027-01-15"), /déjà été traitée/);
});

test("révision : l'architecte rouvre, le lien est retiré, rappel unique après 48 h", async () => {
  const { u, q, token } = await setup();
  const me = { id: u.id, role: "architect", name: "Archi Test" };
  await acceptProposal(token, form({}));
  await reopenDecision(shop, q.id, me);
  assert.equal((await db.quote.findUniqueOrThrow({ where: { id: q.id } })).status, "draft");
  assert.equal(await currentDecision(q.id), null);
  await assert.rejects(() => acceptProposal(token, form({})), /Lien périmé/);

  const again = await createShare(shop, q.id, 1, u.id);
  const d = await acceptProposal(again.token, form({}));
  await db.quoteDecision.update({ where: { id: d.id }, data: { deadline: new Date(Date.now() - 1000) } });
  assert.equal((await currentDecision(q.id))?.late, true);

  // E-mails simulés : le premier envoi à Mikado Deco échoue.
  const outbox: (Mail & { to: string[] })[] = [];
  let failMikado = true;
  setMailTransport(async (mail) => {
    if (failMikado && mail.subject.startsWith("[Mikado Pro]"))
      return { sent: false, reason: "http-500" };
    outbox.push(mail);
    return { sent: true, id: `sim-${outbox.length}` };
  });
  try {
    await remindOverdue();
    const mine = () => outbox.filter((m) => m.idempotencyKey?.startsWith(`decision-${d.id}-`));
    assert.deepEqual(mine().map((m) => m.idempotencyKey), [`decision-${d.id}-architect`]);
    let rows = await db.decisionReminder.findMany({ where: { decisionId: d.id }, orderBy: { kind: "asc" } });
    assert.match(rows.find((r) => r.kind === "architect")?.providerId ?? "", /^sim-/);
    assert.equal(rows.find((r) => r.kind === "mikado")?.sentAt, null);
    assert.equal(rows.find((r) => r.kind === "mikado")?.lastError, "http-500");
    assert.equal((await db.quoteDecision.findUniqueOrThrow({ where: { id: d.id } })).remindedAt, null);

    // Nouveau passage : seul le rappel en échec repart.
    failMikado = false;
    await remindOverdue();
    assert.deepEqual(mine().map((m) => m.idempotencyKey), [
      `decision-${d.id}-architect`,
      `decision-${d.id}-mikado`,
    ]);
    rows = await db.decisionReminder.findMany({ where: { decisionId: d.id } });
    assert.ok(rows.every((r) => r.sentAt));
    assert.notEqual((await db.quoteDecision.findUniqueOrThrow({ where: { id: d.id } })).remindedAt, null);

    // Troisième passage : plus rien.
    await remindOverdue();
    assert.equal(mine().length, 2);
  } finally {
    setMailTransport(null);
  }
  // Rien n'est facturé : la ligne reste en attente de contresignature,
  // et l'architecte peut encore signer après 48 h (rappel seulement).
  assert.equal((await invoiceQueue(shop)).find((r) => r.id === d.id)?.status, "accepted");
  await signDecision(shop, q.id, me, { name: "Archi Test", confirm: "on", seal: await sealOf(q.id, me) });
  assert.equal((await invoiceQueue(shop)).find((r) => r.id === d.id)?.status, "signed");
});

test("commande directe : l'architecte commande sans son client, au prix pro", async () => {
  const { u, q, token } = await setup();
  const me = { id: u.id, role: "architect", name: "Archi Test" };
  const order = { firstName: "Archi", lastName: "Test", terms: "on", firm: "on", remark: "Chantier A" };
  await assert.rejects(() => orderDirect(shop, q.id, 1, me, { ...order, terms: "" }), /conditions générales/);
  await assert.rejects(() => orderDirect(shop, q.id, 1, me, { ...order, firm: "" }), /commande ferme/);
  // Ni un autre compte, ni Mikado Deco.
  await assert.rejects(
    () => orderDirect(shop, q.id, 1, { id: 999999, role: "architect", name: "X" }, order),
    /Seul l'architecte/,
  );
  await assert.rejects(
    () => orderDirect(shop, q.id, 1, { id: u.id, role: "admin", name: "X" }, order),
    /Seul l'architecte/,
  );
  // Une version sans PDF prêt ne se commande pas.
  await assert.rejects(() => orderDirect(shop, q.id, 2, me, order), /changé/);

  const { directOrderPreview } = await import("../../app/services/decision.server");
  const seal = (await directOrderPreview(shop, q.id, 1, u.id))!.seal;
  const d = await orderDirect(shop, q.id, 1, me, { ...order, seal });
  assert.equal(d.status, "signed");
  assert.equal(d.direct, true);
  assert.equal(d.architectName, "Archi Test");
  assert.equal((await db.quote.findUniqueOrThrow({ where: { id: q.id } })).status, "accepted");
  // Le lien client est retiré : le client ne peut plus accepter par-dessus.
  await assert.rejects(() => acceptProposal(token, form({})), /Lien périmé/);
  await assert.rejects(() => orderDirect(shop, q.id, 1, me, order), /déjà reçu une réponse/);

  // Composition du devis : alternative a (1 000 au prix public), option non cochée.
  const st = await architectStatus(shop, u.id);
  const pro = Math.round((100000 * (100 - (st?.current?.discount ?? 0))) / 100);
  const row = (await invoiceQueue(shop)).find((r) => r.quoteId === q.id)!;
  assert.equal(row.status, "signed");
  assert.equal(row.direct, true);
  assert.equal(row.billing?.kind, "architect");
  assert.equal(row.billing?.merchandisePro, pro);
  assert.equal(row.billing?.net, pro + Math.round(pro * 0.05));
  const cur = await currentDecision(q.id);
  assert.equal(cur?.direct, true);
  assert.equal(cur?.billedNet, row.billing?.net);
  // Pas de rappel de contresignature pour une commande directe.
  assert.equal(await remindOverdue(new Date(Date.now() + 72 * 3600_000)) >= 0, true);
  assert.equal(
    (await db.decisionReminder.count({ where: { decisionId: d.id } })),
    0,
  );
});

// Audit, constat 61 : un bureau ouvert tout seul sur sa TVA ne commande ni ne
// contresigne avant la confirmation de Mikado Deco ; il garde ses brouillons.
test("bureau non vérifié : ni commande directe ni contresignature", async () => {
  const { IdentityPending, confirmIdentity } = await import("../../app/services/identity.server");
  const { u, q, token } = await setup();
  await acceptProposal(token, form({}));
  await db.user.update({ where: { id: u.id }, data: { identityVerifiedAt: null } });
  const me = { id: u.id, role: "architect", name: "Archi Test" };
  await assert.rejects(() => signDecision(shop, q.id, me, { name: "Archi Test", confirm: "on" }), IdentityPending);
  assert.equal((await currentDecision(q.id))!.status, "accepted");
  const q2 = await createQuote(shop, state(), u.id);
  assert.ok(q2.id, "le brouillon reste possible");
  await publishQuote(shop, q2.id, 1, null);
  await db.revision.update({
    where: { quoteId_version: { quoteId: q2.id, version: 1 } },
    data: { pdfGeneratedAt: new Date(), pdf: Buffer.from("pdf") },
  });
  const order = { firstName: "Archi", lastName: "Test", terms: "on", firm: "on" };
  await assert.rejects(() => orderDirect(shop, q2.id, 1, me, order), IdentityPending);
  await assert.rejects(() => createShare(shop, q2.id, 1, u.id), IdentityPending);
  await confirmIdentity(u.id, null);
  await signDecision(shop, q.id, me, { name: "Archi Test", confirm: "on", seal: await sealOf(q.id, me) });
  assert.equal((await currentDecision(q.id))!.status, "signed");
});

// Audit, constat 87 : un compte retiré ne reçoit plus aucun avis, ni à
// l'acceptation, ni pour un retour client, ni au rappel, ni à la reprise.
test("titulaire retiré : avis au responsable du bureau, sinon à Mikado Deco", async () => {
  const { sendFeedback } = await import("../../app/services/feedback.server");
  const outbox: Mail[] = [];
  let fail = false;
  setMailTransport(async (m) => {
    if (fail) return { sent: false, reason: "http-503" };
    outbox.push(m);
    return { sent: true, id: `sim-${outbox.length}` };
  });
  try {
    // Sans bureau : repli sur Mikado Deco.
    const a = await setup();
    await db.user.update({ where: { id: a.u.id }, data: { active: false } });
    await sendFeedback(a.token, { name: "Anne Dupont", message: "Plus clair ?", choices: "{}" });
    await acceptProposal(a.token, form({}));
    assert.ok(outbox.length >= 2);
    assert.ok(outbox.every((m) => !m.to.includes(a.u.email)), "rien pour l'ancien compte");
    assert.ok(outbox.every((m) => m.to.includes(process.env.MIKADO_ALERT_EMAIL || "shop@mikadodeco.be")));
    assert.ok(await db.auditLog.findFirst({ where: { kind: "notify.fallback", ref: String(a.q.id) } }));

    // Collègue d'un bureau, retiré pendant la reprise d'un rappel en échec.
    outbox.length = 0;
    const b = await setup();
    const head = await db.user.create({
      data: { email: `head-${Date.now()}@test.be`, name: "Responsable", role: "architect" },
    });
    await db.user.update({ where: { id: b.u.id }, data: { officeId: head.id } });
    const d = await acceptProposal(b.token, form({}));
    assert.deepEqual(outbox.at(-1)!.to, [b.u.email], "titulaire actif : il reçoit");
    await db.quoteDecision.update({ where: { id: d.id }, data: { deadline: new Date(Date.now() - 1000) } });
    fail = true;
    await remindOverdue();
    fail = false;
    await db.user.update({ where: { id: b.u.id }, data: { active: false } });
    outbox.length = 0;
    await remindOverdue();
    const mine = outbox.filter((m) => m.idempotencyKey?.startsWith(`decision-${d.id}-`));
    assert.ok(mine.length >= 1);
    assert.ok(mine.every((m) => !m.to.includes(b.u.email)));
    assert.ok(mine.some((m) => m.to.includes(head.email)), "le responsable actif reçoit le rappel");
  } finally {
    setMailTransport(null);
  }
});

// Audit, constat 67 : révision valable jusqu'au 01/01/2025, horloge réelle
// postérieure. Ni l'aperçu ni l'écriture ne proposent la commande.
test("commande directe : une version expirée ne se commande plus", async () => {
  const { directOrderPreview } = await import("../../app/services/decision.server");
  const { u, q } = await setup();
  const me = { id: u.id, role: "architect", name: "Archi Test" };
  const r = await db.revision.findUniqueOrThrow({ where: { quoteId_version: { quoteId: q.id, version: 1 } } });
  const st = JSON.parse(r.state);
  await db.revision.update({
    where: { id: r.id },
    data: { state: JSON.stringify({ ...st, validity: "2025-01-01" }), issuedAt: new Date("2024-12-15T10:00:00Z") },
  });
  assert.equal(await directOrderPreview(shop, q.id, 1, u.id), null);
  await assert.rejects(
    () => orderDirect(shop, q.id, 1, me, { firstName: "A", lastName: "T", terms: "on", firm: "on" }),
    /plus valable/,
  );
  assert.equal(await db.quoteDecision.count({ where: { quoteId: q.id } }), 0);
  // Version fraîche : commandable.
  const fresh = await setup();
  assert.notEqual(await directOrderPreview(shop, fresh.q.id, 1, fresh.u.id), null);
});

// Audit, constat 68 : le débiteur est figé à la publication. Passer le compte
// en boutique après coup ne fait pas basculer la facture vers le client.
test("débiteur figé : changer le type du compte après publication ou accord ne change rien", async () => {
  const { u, q, token } = await setup();
  const r = await db.revision.findUniqueOrThrow({ where: { quoteId_version: { quoteId: q.id, version: 1 } } });
  assert.equal(r.debtor, "architect");
  await acceptProposal(token, form({}));
  await db.user.update({ where: { id: u.id }, data: { house: true } });
  await signDecision(shop, q.id, { id: u.id, role: "architect", name: "Archi Test" }, { name: "Archi Test", confirm: "on", seal: await sealOf(q.id, { id: u.id, role: "architect", name: "Archi Test" }) });
  const d = await db.quoteDecision.findFirstOrThrow({ where: { quoteId: q.id, status: "signed" } });
  assert.equal(JSON.parse(d.billing!).kind, "architect");

  // Sens inverse : version publiée en compte boutique, passée en architecte.
  const b = await setup();
  await db.user.update({ where: { id: b.u.id }, data: { house: true } });
  const q2 = await createQuote(shop, state(), b.u.id);
  await publishQuote(shop, q2.id, 1, null);
  assert.equal((await db.revision.findFirstOrThrow({ where: { quoteId: q2.id } })).debtor, "direct");
  await db.user.update({ where: { id: b.u.id }, data: { house: false } });
  await db.revision.update({
    where: { quoteId_version: { quoteId: q2.id, version: 1 } },
    data: { pdfGeneratedAt: new Date(), pdf: Buffer.from("pdf") },
  });
  await assert.rejects(
    () => orderDirect(shop, q2.id, 1, { id: b.u.id, role: "architect", name: "A" }, { firstName: "A", lastName: "T", terms: "on", firm: "on" }),
    /facturée au client/,
  );
});

// Audit, constat 75 : la remise change entre l'aperçu et le clic, y compris
// par appel direct. Aucun engagement sur un autre montant que celui affiché.
test("commande directe : remise modifiée entre aperçu et clic, nouvel accord exigé", async () => {
  const { directOrderPreview } = await import("../../app/services/decision.server");
  const { u, q } = await setup();
  const me = { id: u.id, role: "architect", name: "Archi Test" };
  const order = { firstName: "Archi", lastName: "Test", terms: "on", firm: "on" };
  const before = (await directOrderPreview(shop, q.id, 1, u.id))!;
  const cls = await db.architectClass.create({ data: { name: `Test ${Date.now()}`, discount: 25, threshold: 999999999 } });
  await db.user.update({ where: { id: u.id }, data: { classId: cls.id } });
  await assert.rejects(() => orderDirect(shop, q.id, 1, me, { ...order, seal: before.seal }), /a changé/);
  await assert.rejects(() => orderDirect(shop, q.id, 1, me, order), /a changé/, "sans empreinte : refus");
  assert.equal(await db.quoteDecision.count({ where: { quoteId: q.id } }), 0);
  const after = (await directOrderPreview(shop, q.id, 1, u.id))!;
  assert.notEqual(after.net, before.net);
  const d = await orderDirect(shop, q.id, 1, me, { ...order, seal: after.seal });
  assert.equal(JSON.parse(d.billing!).net, after.net);
  await db.architectClass.delete({ where: { id: cls.id } });
});

// Audit, constat 73 : contresigner et rouvrir en même temps, dans les deux
// ordres. Une seule transition gagne ; une signature n'est jamais écrasée.
test("contresignature et réouverture simultanées : une seule transition", async () => {
  for (const order of ["sign-first", "reopen-first"] as const) {
    const { u, q, token } = await setup();
    await acceptProposal(token, form({}));
    const me = { id: u.id, role: "architect", name: "Archi Test" };
    const seal = await sealOf(q.id, me);
    const sign = () => signDecision(shop, q.id, me, { name: "Archi Test", confirm: "on", seal });
    const reopen = () => reopenDecision(shop, q.id, me);
    const r = await Promise.allSettled(order === "sign-first" ? [sign(), reopen()] : [reopen(), sign()]);
    assert.equal(r.filter((x) => x.status === "fulfilled").length, 1, order);
    const all = await db.quoteDecision.findMany({ where: { quoteId: q.id } });
    assert.equal(all.length, 1);
    const quote = await db.quote.findUniqueOrThrow({ where: { id: q.id } });
    if (all[0].status === "signed") assert.equal(quote.status, "accepted", "signé : jamais remis en brouillon");
    else assert.equal(all[0].status, "reopened");
  }
});

// Audit, constat 29 : sans paiement ni date de livraison, seul un accord de
// principe est possible, même par requête directe. L'adresse de livraison ne
// bloque plus : elle se donne avec l'accord (Cyril, 13/12/2026, test suivant).
test("conditions essentielles manquantes : pas d'acceptation ferme", async () => {
  const { u, q } = await setup();
  const raw = JSON.parse((await db.revision.findFirstOrThrow({ where: { quoteId: q.id } })).state);
  const bare = { ...raw, payment: "unspecified", delivery: "À confirmer", shipping: { ...raw.shipping, address1: "", city: "", zip: "" } };
  const q2 = await createQuote(shop, bare, u.id);
  await publishQuote(shop, q2.id, 1, null);
  await db.revision.update({ where: { quoteId_version: { quoteId: q2.id, version: 1 } }, data: { pdfGeneratedAt: new Date(), pdf: Buffer.from("pdf") } });
  const { token } = await createShare(shop, q2.id, 1, u.id);
  await assert.rejects(() => acceptProposal(token, form({})), /modalités de paiement et la date de livraison souhaitée restent/);
  assert.equal(await db.quoteDecision.count({ where: { quoteId: q2.id } }), 0);
  // L'accord de principe passe par une remarque, sans engagement.
  const { sendFeedback } = await import("../../app/services/feedback.server");
  await sendFeedback(token, { name: "Anne Dupont", message: "D'accord sur le principe.", choices: "{}" });
  assert.equal((await db.quote.findUniqueOrThrow({ where: { id: q2.id } })).status, "draft");
});

// Adresse de livraison demandée à la commande (Cyril, 13/12/2026) : un devis
// sans adresse s'accepte ferme si le client la donne avec son accord. Elle est
// gardée sur la décision et reportée dans le devis de travail.
test("adresse de livraison donnée avec l'accord du client", async () => {
  const { u, q } = await setup();
  const raw = JSON.parse((await db.revision.findFirstOrThrow({ where: { quoteId: q.id } })).state);
  const noAddress = { ...raw, shipping: { ...raw.shipping, address1: "", city: "", zip: "" } };
  const q2 = await createQuote(shop, noAddress, u.id);
  await publishQuote(shop, q2.id, 1, null);
  await db.revision.update({ where: { quoteId_version: { quoteId: q2.id, version: 1 } }, data: { pdfGeneratedAt: new Date(), pdf: Buffer.from("pdf") } });
  const { token } = await createShare(shop, q2.id, 1, u.id);
  await assert.rejects(() => acceptProposal(token, form({})), (e: Error & { field?: string }) => e.field === "shipAddress1");
  await assert.rejects(
    () => acceptProposal(token, form({}, { shipAddress1: "Rue 1", shipZip: "12", shipCity: "Uccle" })),
    (e: Error & { field?: string }) => e.field === "shipZip",
  );
  // Test complet du 14/12/2026 : le livreur appelle, le téléphone est requis.
  await assert.rejects(
    () => acceptProposal(token, form({}, { shipAddress1: "Avenue Brugmann 12", shipZip: "1180", shipCity: "Uccle", shipCountry: "BE" })),
    (e: Error & { field?: string }) => e.field === "shipPhone",
  );
  assert.equal(await db.quoteDecision.count({ where: { quoteId: q2.id } }), 0);
  await acceptProposal(token, form({}, { shipAddress1: "Avenue Brugmann 12", shipZip: "1180", shipCity: "Uccle", shipCountry: "BE", shipPhone: "0470 12 34 56" }));
  const d = await db.quoteDecision.findFirstOrThrow({ where: { quoteId: q2.id } });
  assert.equal(JSON.parse(d.deliveryAddress!).city, "Uccle");
  const working = JSON.parse((await db.quote.findUniqueOrThrow({ where: { id: q2.id } })).state);
  assert.equal(working.shipping.address1, "Avenue Brugmann 12");
  // La révision figée (PDF) ne change pas.
  const frozen = JSON.parse((await db.revision.findFirstOrThrow({ where: { quoteId: q2.id } })).state);
  assert.equal(frozen.shipping.address1, "");
});

// Audit, constats 31 et 24 : scénario de référence. Le client retient le
// noyer et la lampe (1 050 € HTVA, 220,50 € de TVA, 1 270,50 € TVAC). Le PDF
// signé commence par cette sélection ; la proposition initiale suit en
// annexe ; la copie du lien n'a pas l'IP.
test("PDF signé : sélection acceptée en tête, annexe datée, sans IP dans la copie du lien", async () => {
  const { execFileSync } = await import("node:child_process");
  const { writeFileSync, mkdtempSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const { sharePdf } = await import("../../app/services/share.server");
  const { PDFDocument } = await import("pdf-lib");
  const { u, q, token } = await setup();
  const base = await PDFDocument.create();
  base.addPage().drawText("PROPOSITION INITIALE", { x: 50, y: 700 });
  await db.revision.update({ where: { quoteId_version: { quoteId: q.id, version: 1 } }, data: { pdf: Buffer.from(await base.save()) } });
  const d = await acceptProposal(token, form({ groups: { g: "b" }, options: { opt: true } }), { ip: "203.0.113.9" });
  assert.equal(d.net, 105000);
  assert.equal(d.tax, 22050);
  assert.equal(d.gross, 127050);
  const out = await sharePdf(token);
  assert.ok(out);
  const dir = mkdtempSync(join(tmpdir(), "pdf-"));
  writeFileSync(join(dir, "s.pdf"), out!.bytes);
  const page = (n: number) => execFileSync("pdftotext", ["-f", String(n), "-l", String(n), "-layout", join(dir, "s.pdf"), "-"]).toString();
  const p1 = page(1);
  assert.match(p1, /Sélection acceptée/);
  assert.match(p1, /Salon · b/);
  assert.match(p1, /Salon · opt/);
  assert.doesNotMatch(p1, /Salon · a\b/);
  assert.match(p1, /1 270,50|1270,50/);
  assert.doesNotMatch(p1, /203\.0\.113\.9/);
  // Page des signatures (15/12/2026) : les deux signatures, puis le journal
  // daté en annexe, sans IP dans la copie du lien ; la proposition initiale suit.
  const p2 = page(2);
  assert.match(p2, /Signatures/);
  assert.match(p2, /Annexe : journal de signature/);
  assert.match(p2, /Heure de l'accord : \d{4}-\d{2}-\d{2}T/);
  assert.match(p2, /Annexe : la proposition initiale R1/);
  assert.doesNotMatch(p2, /203\.0\.113\.9|Adresse IP/);
  assert.match(page(3), /PROPOSITION INITIALE/);
  void u;
});

// Audit, constats 32 et 33 : avant de contresigner, l'architecte voit la vente
// finale du client et son coût pro. Il ne s'engage que sur le montant affiché.
test("contresignature : vente finale et coût pro affichés, montant changé refusé", async () => {
  const { u, q, token } = await setup();
  const me = { id: u.id, role: "architect", name: "Archi Test" };
  const cls = await db.architectClass.create({ data: { name: `Lin ${Date.now()}`, discount: 10, threshold: 999999999 } });
  await db.user.update({ where: { id: u.id }, data: { classId: cls.id } });
  try {
    await acceptProposal(token, form({ groups: { g: "b" }, options: { opt: true } }));

    // Vente finale : la ligne b et l'option, pas l'offre initiale (ligne a).
    const cur = (await currentDecision(q.id))!;
    assert.deepEqual(
      cur.lines.map((l) => [l.name, l.kind]),
      [["b", "product"], ["opt", "option"], [cur.lines[2].name, "delivery"]],
    );
    assert.equal(cur.net, 105000);

    // Coût pro : 1 000 moins 10 % = 900, livraison 5 % = 45, soit 945 HTVA.
    const p = (await signPreview(shop, q.id, me))!;
    assert.equal(p.kind, "architect");
    assert.equal(p.net, 94500);
    assert.equal(await signPreview(shop, q.id, { id: 999999, role: "admin", name: "X" }), null);

    // La classe change entre l'affichage et le clic : refus, rien d'écrit.
    await db.architectClass.update({ where: { id: cls.id }, data: { discount: 25 } });
    await assert.rejects(
      () => signDecision(shop, q.id, me, { name: "Archi Test", confirm: "on", seal: p.seal }),
      /a changé depuis l'affichage/,
    );
    await assert.rejects(() => signDecision(shop, q.id, me, { name: "Archi Test", confirm: "on" }), /a changé/);
    assert.equal((await db.quoteDecision.findFirstOrThrow({ where: { quoteId: q.id } })).status, "accepted");

    const again = (await signPreview(shop, q.id, me))!;
    await signDecision(shop, q.id, me, { name: "Archi Test", confirm: "on", seal: again.seal });
    const d = await db.quoteDecision.findFirstOrThrow({ where: { quoteId: q.id } });
    assert.equal(JSON.parse(d.billing!).net, again.net);
    assert.equal(await signPreview(shop, q.id, me), null, "plus rien à contresigner");
  } finally {
    await db.user.update({ where: { id: u.id }, data: { classId: null } });
    await db.architectClass.delete({ where: { id: cls.id } });
  }
});

// Audit, constat 69 : retrait du lien et accord du client en même temps.
// Une révocation acquise avant l'écriture de l'accord l'empêche ; jamais un
// accord enregistré sur un lien déjà retiré.
test("retrait du lien et accord simultanés : jamais d'accord sur un lien retiré", async () => {
  const { revokeShares } = await import("../../app/services/share.server");
  let refused = 0;
  for (let i = 0; i < 8; i++) {
    const { q, token } = await setup();
    const r = await Promise.allSettled(
      i % 2 ? [revokeShares(shop, q.id), acceptProposal(token, form({}))] : [acceptProposal(token, form({})), revokeShares(shop, q.id)],
    );
    const accepted = r.filter((x, k) => x.status === "fulfilled" && (i % 2 ? k === 1 : k === 0)).length;
    if (!accepted) refused++;
    const d = await db.quoteDecision.findFirst({ where: { quoteId: q.id } });
    const s = await db.quoteShare.findFirstOrThrow({ where: { quoteId: q.id } });
    assert.ok(s.revokedAt, "le lien finit retiré");
    if (d) assert.ok(d.acceptedAt <= s.revokedAt!, "accord enregistré avant le retrait");
  }
  // Retrait en cours (verrou pris, pas encore validé) quand le client accepte :
  // l'accord passe le premier contrôle, attend le verrou, puis est refusé.
  {
    const { q, token } = await setup();
    const revoke = db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Quote" WHERE id = ${q.id} FOR UPDATE`;
      await tx.quoteShare.updateMany({ where: { quoteId: q.id, revokedAt: null }, data: { revokedAt: new Date() } });
      await new Promise((r) => setTimeout(r, 300));
    });
    await new Promise((r) => setTimeout(r, 50));
    const accept = acceptProposal(token, form({}));
    await revoke;
    await assert.rejects(accept, /Lien périmé/);
    assert.equal(await db.quoteDecision.count({ where: { quoteId: q.id } }), 0);
  }
  // Retrait d'abord, puis accord : refusé.
  const { q, token } = await setup();
  await revokeShares(shop, q.id);
  await assert.rejects(() => acceptProposal(token, form({})), /Lien périmé/);
  assert.equal(await db.quoteDecision.count({ where: { quoteId: q.id } }), 0);
  assert.ok(refused >= 0);
});

// Audit, constat 35 : reçu au client à l'accord (PDF signé joint), puis à la
// confirmation ; un échec est repris par la tâche, sans doublon. Sans adresse
// du client, rien ne part et aucune ligne n'est créée.
test("reçu au client : accord, confirmation, échec puis reprise sans doublon", async () => {
  const { PDFDocument } = await import("pdf-lib");
  const { retryOutbox } = await import("../../app/services/outbox.server");
  const u = await db.user.create({
    data: { email: `r-${Date.now()}-${Math.random()}@test.be`, name: "Archi Reçu", role: "architect" },
  });
  await saveFirm(u.id, { name: "Atelier Reçu", legalForm: "PP", address: "Rue 1", vat: "BE1", phone: "", email: "atelier@example.test", website: "", iban: "BE68539007547034" });
  // CGV du bureau en PDF de deux pages, jointes à l'exemplaire signé (14/12/2026).
  const { saveTermsPdf } = await import("../../app/services/firm.server");
  const terms = await PDFDocument.create();
  terms.addPage();
  terms.addPage();
  // SAFETY: pdf-lib renvoie un Uint8Array sur un ArrayBuffer.
  await saveTermsPdf(u.id, new File([(await terms.save()) as Uint8Array<ArrayBuffer>], "cgv.pdf", { type: "application/pdf" }));
  // Acompte de 30 % : virement au bureau à la contresignature.
  const q = await createQuote(shop, { ...state(), depositPercent: 30, email: "client@example.test" }, u.id);
  await publishQuote(shop, q.id, 1, null);
  const pdf = await PDFDocument.create();
  pdf.addPage();
  await db.revision.update({
    where: { quoteId_version: { quoteId: q.id, version: 1 } },
    data: { pdfGeneratedAt: new Date(), pdf: Buffer.from(await pdf.save()) },
  });
  const { token } = await createShare(shop, q.id, 1, u.id);
  const outbox: (Mail & { to: string[] })[] = [];
  let down = true;
  setMailTransport(async (mail) => {
    if (down && mail.to.includes("client@example.test")) return { sent: false, reason: "network" };
    outbox.push(mail);
    return { sent: true, id: `sim-${outbox.length}` };
  });
  try {
    const d = await acceptProposal(token, form({}, { firstName: "Zoé", lastName: "Client" }));
    const toClient = () => outbox.filter((m) => m.to.includes("client@example.test"));
    assert.equal(toClient().length, 0, "fournisseur en panne : rien de parti");
    let row = await db.mailOutbox.findUniqueOrThrow({ where: { key: `client-accepted-${d.id}` } });
    assert.equal(row.sentAt, null);
    assert.equal(row.lastError, "network");

    down = false;
    await retryOutbox();
    await retryOutbox();
    const [receipt] = toClient();
    assert.equal(toClient().length, 1);
    assert.match(receipt.subject, /Votre accord est enregistré/);
    assert.equal(receipt.replyTo, "atelier@example.test");
    assert.equal(receipt.idempotencyKey, `client-accepted-${d.id}`);
    assert.match(receipt.text, /Zoé Client/);
    assert.match(receipt.text, /heure de Bruxelles/);
    assert.match(receipt.text, /Prochaine étape : la confirmation de la commande/);
    assert.equal(receipt.attachments?.length, 1);
    assert.match(receipt.attachments![0].filename, /-signe\.pdf$/);
    const signed = receipt.attachments![0].content.toString("latin1");
    assert.ok(!signed.includes("Adresse IP"), "reçu du client sans IP");
    const signedDoc = await PDFDocument.load(receipt.attachments![0].content);
    const { acceptanceForRevision } = await import("../../app/services/share.server");
    const { withAcceptance } = await import("../../app/domain/acceptance-pdf");
    const accepted = await acceptanceForRevision(q.id, d.revisionId);
    const bare = await PDFDocument.load(
      await withAcceptance(await pdf.save(), { ...accepted!, number: "x", version: 1, shared: true }),
    );
    assert.equal(signedDoc.getPageCount(), bare.getPageCount() + 2, "CGV ajoutées à la fin");

    const me = { id: u.id, role: "architect", name: "Archi Reçu" };
    await signDecision(shop, q.id, me, { name: "Archi Reçu", confirm: "on", seal: await sealOf(q.id, me) });
    assert.equal(toClient().length, 2);
    assert.match(toClient()[1].subject, /Commande confirmée/);
    const confirmed = toClient()[1];
    assert.match(confirmed.text, /Montant à virer/);
    assert.match(confirmed.text, /BE68 5390 0754 7034/);
    assert.match(confirmed.text, /\+\+\+\d{3}\/\d{4}\/\d{5}\+\+\+/);
    assert.ok(confirmed.attachments?.some((a) => a.filename === "virement-qr.png"), "QR de virement joint");
    row = await db.mailOutbox.findUniqueOrThrow({ where: { key: `client-signed-${d.id}` } });
    assert.ok(row.sentAt);
    const page = await decisionForShare(d.shareId!);
    assert.ok(page?.confirmedAt, "la page du lien dit que la commande est confirmée");

    // Réouverture : le client est prévenu que l'accord n'est plus en cours.
    const q3 = await createQuote(shop, { ...state(), email: "client@example.test" }, u.id);
    await publishQuote(shop, q3.id, 1, null);
    await db.revision.update({
      where: { quoteId_version: { quoteId: q3.id, version: 1 } },
      data: { pdfGeneratedAt: new Date(), pdf: Buffer.from(await pdf.save()) },
    });
    const s3 = await createShare(shop, q3.id, 1, u.id);
    await acceptProposal(s3.token, form({}));
    await reopenDecision(shop, q3.id, me);
    assert.match(toClient().at(-1)!.subject, /Proposition rouverte/);
    assert.match(toClient().at(-1)!.text, /L’ancien lien ne permet plus de signer/);
  } finally {
    setMailTransport(null);
  }

  // Sans adresse du client : rien ne part, la ligne se ferme sans envoi.
  const { token: t2 } = await setup();
  const d2 = await acceptProposal(t2, form({}));
  const r2 = await db.mailOutbox.findUniqueOrThrow({ where: { key: `client-accepted-${d2.id}` } });
  assert.equal(r2.providerId, null);
  assert.equal(r2.lastError, "nothing-to-send");
});

// Audit du 12/12 : l'acompte demandé à l'architecte est figé à la
// contresignature. Un changement du seuil « petit projet » ensuite ne change
// ni le pourcentage ni le montant d'une commande déjà signée.
test("acompte figé à la contresignature et à la commande directe", async () => {
  const before = process.env.PRO_SMALL_PROJECT_MAX_EUR;
  try {
    delete process.env.PRO_SMALL_PROJECT_MAX_EUR;
    const a = await setup();
    await acceptProposal(a.token, form({}));
    const me = { id: a.u.id, role: "architect", name: "Archi Test" };
    await signDecision(shop, a.q.id, me, { name: "Archi Test", confirm: "on", seal: await sealOf(a.q.id, me) });
    const b = await setup();
    const { directOrderPreview } = await import("../../app/services/decision.server");
    const meB = { id: b.u.id, role: "architect", name: "Archi Test" };
    const seal = (await directOrderPreview(shop, b.q.id, 1, b.u.id))!.seal;
    await orderDirect(shop, b.q.id, 1, meB, { firstName: "Archi", lastName: "Test", terms: "on", firm: "on", remark: "", seal });

    // Seuil relevé après coup : ces montants deviendraient des « petits projets ».
    process.env.PRO_SMALL_PROJECT_MAX_EUR = "1000000";
    for (const q of [a.q, b.q]) {
      const row = (await invoiceQueue(shop)).find((r) => r.quoteId === q.id)!;
      const stored = JSON.parse(
        (await db.quoteDecision.findFirstOrThrow({ where: { quoteId: q.id } })).billing!,
      );
      assert.equal(stored.deposit.percent, 40, "acompte gardé en base");
      assert.equal(row.deposit?.percent, 40);
      assert.equal(row.deposit?.small, false);
      assert.equal(row.deposit?.amount, Math.round((row.billing!.net * 40) / 100));
    }
    // Une décision signée avant ce gel garde le calcul du jour.
    await db.quoteDecision.updateMany({
      where: { quoteId: a.q.id },
      data: { billing: JSON.stringify({ ...JSON.parse((await db.quoteDecision.findFirstOrThrow({ where: { quoteId: a.q.id } })).billing!), deposit: undefined }) },
    });
    assert.equal((await invoiceQueue(shop)).find((r) => r.quoteId === a.q.id)?.deposit?.percent, 30);
  } finally {
    if (before === undefined) delete process.env.PRO_SMALL_PROJECT_MAX_EUR;
    else process.env.PRO_SMALL_PROJECT_MAX_EUR = before;
  }
});

// Audit du 12/12 : une nouvelle révision figée ferme le lien de l'ancienne ;
// le client ne peut plus accepter une offre que l'architecte a remplacée.
test("nouvelle révision : l'ancien lien ne s'accepte plus", async () => {
  const { saveQuote } = await import("../../app/services/quotes.server");
  const { q, token } = await setup();
  await saveQuote(shop, q.id, 1, state());
  await publishQuote(shop, q.id, 2, null);
  await assert.rejects(() => acceptProposal(token, form({})), /Lien périmé/);
  assert.equal((await db.quote.findUniqueOrThrow({ where: { id: q.id } })).status, "draft");
});
