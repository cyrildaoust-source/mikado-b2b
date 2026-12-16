import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import db from "../../app/db.server";
import { emptyQuote, lineSchema, type QuoteState } from "../../app/domain/quote";
import { createQuote } from "../../app/services/quotes.server";
import { publishQuote } from "../../app/services/conversion.server";
import { saveFirm } from "../../app/services/firm.server";
import { createShare } from "../../app/services/share.server";
import { acceptProposal, orderDirect } from "../../app/services/decision.server";
import { sendFeedback } from "../../app/services/feedback.server";
import { MAX_ATTEMPTS, retryOutbox } from "../../app/services/outbox.server";
import { applyMailEvent, verifyResendSignature } from "../../app/services/mail-events.server";
import { sendMail, setMailTransport, type Mail } from "../../app/services/mail.server";

const shop = `outbox-${Date.now()}.local`;
const CLIENT = "Gaëlle Reconnaissable";
const REMARK = "Remarque-secrète-42";

function state(): QuoteState {
  const s = emptyQuote();
  const line = lineSchema.parse({ id: "a", name: "Chaise", qty: 1, price: 50000, discount: 0, vatRate: 21, sourcePrice: 50000 });
  return {
    ...s,
    client: CLIENT,
    project: "Projet Confidentiel Villa",
    payment: "full",
    terms: "Comptant",
    delivery: "Livraison sous 6 semaines",
    shipping: { ...s.shipping, address1: "Rue Fictive 1", city: "Uccle", zip: "1180" },
    groups: [{ id: "g", section: "Salon", sectionId: "s", selected: "a", syncQty: true, items: [line] }],
  };
}

async function setup() {
  const u = await db.user.create({
    data: { email: `o-${Date.now()}-${Math.random()}@test.be`, name: "Archi File", role: "architect" },
  });
  await saveFirm(u.id, { name: "Bureau Discret", legalForm: "PP", legacyAddress: "Rue 1", vat: "BE1", phone: "", email: "", website: "", iban: "BE68539007547034" });
  const q = await createQuote(shop, state(), u.id);
  await publishQuote(shop, q.id, 1, null);
  await db.revision.update({
    where: { quoteId_version: { quoteId: q.id, version: 1 } },
    data: { pdfGeneratedAt: new Date(), pdf: Buffer.from("pdf") },
  });
  const { token } = await createShare(shop, q.id, 1, u.id);
  return { u, q, token };
}

const accept = { firstName: "Gaëlle", lastName: "Reconnaissable", terms: "on", firm: "on", remark: REMARK, choices: "{}" };

test("transport coupé après l'accord : la décision reste, un seul avis part à la reprise", async () => {
  const { u, token } = await setup();
  const outbox: (Mail & { to: string[] })[] = [];
  let down = true;
  setMailTransport(async (m) => (down ? { sent: false, reason: "network" } : (outbox.push(m), { sent: true, id: `sim-${outbox.length}` })));
  try {
    const d = await acceptProposal(token, accept);
    assert.ok(await db.quoteDecision.findUnique({ where: { id: d.id } }), "décision enregistrée");
    const row = await db.mailOutbox.findUniqueOrThrow({ where: { key: `accepted-architect-${d.id}` } });
    assert.equal(row.sentAt, null);
    assert.equal(row.lastError, "network");
    down = false;
    await retryOutbox();
    await retryOutbox();
    const mine = outbox.filter((m) => m.idempotencyKey === `accepted-architect-${d.id}`);
    assert.equal(mine.length, 1, "un seul avis");
    assert.deepEqual(mine[0].to, [u.email], "au bon destinataire");
    assert.match(mine[0].subject, /^Acceptation à contresigner · /);
    for (const secret of [CLIENT, "Gaëlle", "Villa", REMARK, "Bureau Discret"])
      assert.ok(!mine[0].subject.includes(secret), `objet sans « ${secret} »`);
  } finally {
    setMailTransport(null);
  }
});

test("échecs répétés : Mikado Deco est prévenu une fois, sans donnée client", async () => {
  const { token } = await setup();
  const alerts: Mail[] = [];
  setMailTransport(async (m) => {
    if (m.tag?.startsWith("alerte-")) return alerts.push(m), { sent: true, id: "a" };
    return { sent: false, reason: "http-500" };
  });
  try {
    const d = await acceptProposal(token, accept);
    for (let i = 0; i < MAX_ATTEMPTS + 2; i++) await retryOutbox();
    const row = await db.mailOutbox.findUniqueOrThrow({ where: { key: `accepted-architect-${d.id}` } });
    assert.equal(row.attempts, MAX_ATTEMPTS, "plus d'essai au-delà du plafond");
    assert.ok(row.alertedAt);
    const mine = alerts.filter((m) => m.text.includes(`accepted-architect-${d.id}`));
    assert.equal(mine.length, 1);
    for (const secret of [CLIENT, REMARK, "Villa"]) assert.ok(!mine[0].text.includes(secret) && !mine[0].subject.includes(secret));
  } finally {
    setMailTransport(null);
  }
});

test("commande directe et retour du client passent aussi par la file", async () => {
  const a = await setup();
  const b = await setup();
  const sent: Mail[] = [];
  setMailTransport(async (m) => (sent.push(m), { sent: true, id: `sim-${sent.length}` }));
  try {
    const me = { id: a.u.id, role: "architect", name: "Archi File" };
    const { directOrderPreview } = await import("../../app/services/decision.server");
    const seal = (await directOrderPreview(shop, a.q.id, 1, a.u.id))!.seal;
    const d = await orderDirect(shop, a.q.id, 1, me, { firstName: "Archi", lastName: "File", terms: "on", firm: "on", remark: "", seal });
    const direct = await db.mailOutbox.findUniqueOrThrow({ where: { key: `direct-mikado-${d.id}` } });
    assert.ok(direct.sentAt && direct.providerId);
    const m = sent.find((x) => x.idempotencyKey === `direct-mikado-${d.id}`)!;
    // Constat 94 : référence et révision dans les deux formats, dossier exact.
    assert.match(m.text, /version R1/);
    assert.match(m.text, new RegExp(`a-facturer\\?dossier=${d.id}#decision-${d.id}`));
    assert.match(m.text, /Montant pro (à facturer|avant crédit)/);

    const fb = await sendFeedback(b.token, { firstName: "Gaëlle", lastName: "Reconnaissable", message: REMARK, choices: "{}" });
    const fm = sent.find((x) => x.idempotencyKey === `feedback-architect-${fb.id}`)!;
    // Un mot sans changement de choix : une question, pas une révision (15/12/2026).
    assert.match(fm.subject, /^Question du client · /);
    assert.ok(!fm.subject.includes("Gaëlle") && !fm.subject.includes("Villa"));
  } finally {
    setMailTransport(null);
  }
});

test("journaux : étiquette opaque, jamais l'objet ni l'adresse", async () => {
  const logs: string[] = [];
  const keep = { info: console.info, error: console.error };
  console.info = (...a: unknown[]) => void logs.push(a.join(" "));
  console.error = (...a: unknown[]) => void logs.push(a.join(" "));
  const env = process.env.MAIL_SIMULATE;
  process.env.MAIL_SIMULATE = "true";
  try {
    await sendMail({ to: ["gaelle@example.test"], subject: `${CLIENT} a accepté`, text: REMARK, tag: "accepted-architect-1" });
  } finally {
    console.info = keep.info;
    console.error = keep.error;
    process.env.MAIL_SIMULATE = env;
  }
  const all = logs.join("\n");
  assert.match(all, /accepted-architect-1/);
  for (const secret of [CLIENT, REMARK, "gaelle@example.test"]) assert.ok(!all.includes(secret), secret);
});

test("Resend : 200 sans identifiant n'est pas un envoi", async () => {
  const keep = { fetch: globalThis.fetch, key: process.env.RESEND_API_KEY, sim: process.env.MAIL_SIMULATE };
  process.env.RESEND_API_KEY = "re_test_fictif";
  delete process.env.MAIL_SIMULATE;
  const quiet = console.error;
  console.error = () => {};
  try {
    // SAFETY: faux fetch : le test n'appelle que la forme (url, init).
    globalThis.fetch = (async () => new Response("{}", { status: 200 })) as typeof fetch;
    assert.deepEqual(await sendMail({ to: ["x@example.test"], subject: "s", text: "t" }), { sent: false, reason: "no-id" });
    let request: RequestInit | undefined;
    globalThis.fetch = async (_, options) => {
      request = options;
      return Response.json({ id: "em_1" });
    };
    const mail = {
      to: ["x@example.test"], subject: "s", text: "t", html: '<img src="cid:logo">',
      replyTo: "reply@example.test", idempotencyKey: "test-42",
      attachments: [{ filename: "devis.pdf", content: Buffer.from("pdf") }],
      inline: [{ filename: "logo.png", content: Buffer.from("logo"), contentId: "logo" }],
    };
    assert.deepEqual(await sendMail(mail), { sent: true, id: "em_1" });
    assert.equal(new Headers(request?.headers).get("idempotency-key"), mail.idempotencyKey);
    assert.ok(request?.signal instanceof AbortSignal);
    const payload = JSON.parse(String(request?.body));
    assert.equal(payload.reply_to, mail.replyTo);
    assert.deepEqual(payload.attachments, [
      { filename: "devis.pdf", content: Buffer.from("pdf").toString("base64") },
      { filename: "logo.png", content: Buffer.from("logo").toString("base64"), content_id: "logo" },
    ]);
    globalThis.fetch = async () => Response.json({ name: "rate_limit_exceeded", message: "Too many requests" }, { status: 429 });
    assert.deepEqual(await sendMail(mail), { sent: false, reason: "http-429" });
    globalThis.fetch = async () => { throw Error("offline"); };
    assert.deepEqual(await sendMail(mail), { sent: false, reason: "network" });
  } finally {
    globalThis.fetch = keep.fetch;
    console.error = quiet;
    if (keep.key === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = keep.key;
    if (keep.sim !== undefined) process.env.MAIL_SIMULATE = keep.sim;
  }
});

test("événements Resend : signature exigée, livraison et rejet notés une fois", async () => {
  const secret = `whsec_${Buffer.from("secret-de-test-fictif-0123456789").toString("base64")}`;
  const sign = (body: string, id = "msg_1", ts = Math.floor(Date.now() / 1000)) => {
    const sig = createHmac("sha256", Buffer.from(secret.slice(6), "base64")).update(`${id}.${ts}.${body}`).digest("base64");
    return new Headers({ "svix-id": id, "svix-timestamp": String(ts), "svix-signature": `v1,${sig}` });
  };
  const body = JSON.stringify({ type: "email.delivered", data: { email_id: "em_x" } });
  assert.equal(verifyResendSignature(sign(body), body, secret), true);
  assert.equal(verifyResendSignature(sign(body), body + " ", secret), false, "corps modifié");
  assert.equal(verifyResendSignature(sign(body), body, "whsec_" + Buffer.from("autre").toString("base64")), false, "mauvais secret");
  assert.equal(verifyResendSignature(sign(body, "msg_1", Math.floor(Date.now() / 1000) - 3600), body, secret), false, "trop ancien");
  assert.equal(verifyResendSignature(sign(body), body, ""), false, "sans secret configuré");

  const key = `test-${Date.now()}`;
  await db.mailOutbox.create({ data: { key, kind: "test", refId: 1, sentAt: new Date(), providerId: `em_${key}` } });
  const alerts: Mail[] = [];
  setMailTransport(async (m) => (alerts.push(m), { sent: true, id: "a" }));
  try {
    assert.equal(await applyMailEvent({ type: "email.delivered", data: { email_id: `em_${key}` } }), "delivered");
    assert.equal(await applyMailEvent({ type: "email.delivered", data: { email_id: `em_${key}` } }), "unchanged", "doublon sans effet");
    assert.equal(await applyMailEvent({ type: "email.bounced", data: { email_id: `em_${key}` } }), "bounced");
    assert.equal(await applyMailEvent({ type: "email.bounced", data: { email_id: `em_${key}` } }), "unchanged");
    assert.equal(alerts.length, 1, "une alerte pour un rejet");
    assert.equal(await applyMailEvent({ type: "email.delivered", data: { email_id: "inconnu" } }), "unchanged");
    assert.equal(await applyMailEvent({ type: "email.opened", data: { email_id: `em_${key}` } }), "ignored");
  } finally {
    setMailTransport(null);
  }
});

test("reprise des reçus : la tâche quotidienne sait bâtir chaque sorte de message", async () => {
  const { registerMailBuilders } = await import("../../app/services/mail-builders.server");
  const { enqueueMail } = await import("../../app/services/outbox.server");
  registerMailBuilders();
  const refId = Date.now() % 1_000_000;
  const kinds = ["feedback-architect", "delay-architect", "issue-mikado", "issue-architect"];
  for (const kind of kinds) await enqueueMail(db, kind, refId);
  await retryOutbox();
  for (const kind of kinds) {
    const row = await db.mailOutbox.findUniqueOrThrow({ where: { key: `${kind}-${refId}` } });
    assert.notEqual(row.lastError, "no-builder", kind);
  }
});
