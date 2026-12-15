import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import { emptyQuote, lineSchema, type QuoteState } from "../../app/domain/quote";
import { createQuote, saveQuote } from "../../app/services/quotes.server";
import { publishQuote } from "../../app/services/conversion.server";
import { saveFirm } from "../../app/services/firm.server";
import { createShare } from "../../app/services/share.server";
import { setMailTransport, type Mail } from "../../app/services/mail.server";
import { acceptProposal, signDecision, signPreview } from "../../app/services/decision.server";
import {
  loadOrders,
  setBrandStep,
  setDelivered,
} from "../../app/services/orders.server";
import {
  markFeedbackApplied,
  feedbackForShare,
  quoteFeedbacks,
  sendFeedback,
} from "../../app/services/feedback.server";
import type { Line } from "../../app/domain/quote";

const shop = `orders-${Date.now()}.local`;
const line = (id: string, price: number, extra: Partial<Line> = {}) =>
  lineSchema.parse({ id, name: id, qty: 1, price, discount: 0, vatRate: 21, sourcePrice: price, ...extra });

function state(): QuoteState {
  const s = emptyQuote();
  s.project = "Maison test";
  s.client = "Anne Dupont";
  // Conditions essentielles fixées : l'offre peut être acceptée ferme (constat 29).
  Object.assign(s, { payment: "full", terms: "Comptant à la commande", delivery: "Livraison sous 6 semaines",
    shipping: { ...s.shipping, address1: "Rue Haute 1", city: "Bruxelles", zip: "1000" },
    access: { floor: "3e", lift: "no", hoist: "yes", parking: "Zone de livraison", hours: "", notes: "" } });
  s.groups = [
    { id: "g", section: "Salon", sectionId: "s", selected: "a", syncQty: true,
      items: [line("a", 100000, { vendor: "Vitra" }), line("b", 80000, { vendor: "Hay" })] },
    { id: "h", section: "Salon", sectionId: "s", selected: "c", syncQty: true,
      items: [line("c", 50000, { vendor: "Vitra", qty: 2 })] },
  ];
  s.extras = [
    { ...line("opt", 20000, { vendor: "Kvadrat" }), selected: false, parent: "g" },
    // Prestation : jamais commandée chez une marque.
    { ...line("pose", 30000), selected: true },
  ];
  return s;
}

async function setup(house = false) {
  const u = await db.user.create({
    data: { email: `o-${Date.now()}-${Math.random()}@test.be`, name: "Archi Test", role: "architect", house },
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

test("retour du client sans accepter : enregistré, architecte prévenu, choix repris", async () => {
  const mails: Mail[] = [];
  setMailTransport(async (m) => (mails.push(m), { sent: true as const, id: "x" }));
  const { u, q, token } = await setup();
  await assert.rejects(
    () => sendFeedback(token, { name: "Anne", message: " ", choices: "{}" }),
    /Changez un choix/,
  );
  await sendFeedback(token, {
    name: "Anne",
    message: "Le tissu existe-t-il en vert ?",
    choices: JSON.stringify({ groups: { g: "b" }, options: { opt: true } }),
  });
  // Rien n'est accepté.
  assert.equal((await db.quote.findUniqueOrThrow({ where: { id: q.id } })).status, "draft");
  assert.equal(mails.length, 1);
  assert.deepEqual(mails[0].to, [u.email]);
  assert.match(mails[0].text, /Le tissu existe-t-il en vert/);
  assert.match(mails[0].text, /Préfère b à a/);
  assert.match(mails[0].text, /Ajoute l'option opt/);

  // Le mot est facultatif quand le client change ses choix (Cyril, 05/12/2026).
  await sendFeedback(token, {
    name: "Anne",
    message: "",
    choices: JSON.stringify({ groups: { g: "b" } }),
  });
  assert.equal(mails.length, 2);
  assert.match(mails[1].text, /^Anne demande des changements\./);
  assert.match(mails[1].text, /Préfère b à a/);
  await db.quoteFeedback.deleteMany({ where: { quoteId: q.id, message: "" } });
  mails.pop();

  const [fb] = await quoteFeedbacks(q.id);
  assert.equal(fb.current, true);
  assert.deepEqual(fb.changes, ["Préfère b à a", "Ajoute l'option opt"]);
  const share = await db.quoteShare.findFirstOrThrow({ where: { quoteId: q.id } });
  assert.equal((await feedbackForShare(share.id))?.name, "Anne");

  // L'architecte reprend ses choix à l'écran ; le retour est marqué « repris »,
  // puis « Annuler » retire la marque (constat 32).
  assert.deepEqual(fb.choices.groups, { g: "b" });
  assert.equal(fb.applied, false);
  await assert.rejects(() => markFeedbackApplied("autre.local", q.id, fb.id, true), /introuvable/);
  await markFeedbackApplied(shop, q.id, fb.id, true);
  assert.equal((await quoteFeedbacks(q.id))[0].applied, true);
  await markFeedbackApplied(shop, q.id, fb.id, false);
  assert.equal((await quoteFeedbacks(q.id))[0].applied, false);
  setMailTransport(null);
});

test("commandes par marque : après contresignature, cochées et suivies jusqu'à la livraison", async () => {
  setMailTransport(async () => ({ sent: true as const, id: "x" }));
  const { u, q, token } = await setup();
  // Pas de commande avant la contresignature.
  assert.equal((await loadOrders(shop, null, { quoteId: q.id })).projects.length, 0);
  await acceptProposal(token, {
    firstName: "Anne", lastName: "Dupont", terms: "on", firm: "on", remark: "",
    choices: JSON.stringify({ groups: { g: "a" }, options: { opt: true } }),
  });
  assert.equal((await loadOrders(shop, null, { quoteId: q.id })).projects.length, 0);
  await signDecision(shop, q.id, { id: u.id, role: "architect", name: u.name }, { name: "Archi", confirm: "on", seal: (await signPreview(shop, q.id, { id: u.id, role: "architect", name: u.name }))?.seal ?? "" });

  let [p] = (await loadOrders(shop, null, { quoteId: q.id })).projects;
  // Choix du client : a (Vitra), c ×2 (Vitra), option (Kvadrat) ; ni b ni la pose.
  assert.deepEqual(p.brands.map((b) => b.vendor), ["Vitra", "Kvadrat"]);
  assert.deepEqual(p.brands[0].lines.map((l) => `${l.qty}×${l.name}`), ["1×a", "2×c"]);
  assert.equal(p.progress.step, "todo");

  assert.equal(await setBrandStep("autre.local", q.id, "Vitra", "ordered", true), false);
  assert.equal(await setBrandStep(shop, q.id, "Vitra", "ordered", true, "PO-12"), true);
  [p] = (await loadOrders(shop, null, { quoteId: q.id })).projects;
  assert.equal(p.brands[0].reference, "PO-12");
  assert.equal(p.progress.step, "partial");
  // Cocher « arrivé » vaut commande passée.
  await setBrandStep(shop, q.id, "Kvadrat", "arrived", true);
  await setBrandStep(shop, q.id, "Vitra", "arrived", true);
  [p] = (await loadOrders(shop, null, { quoteId: q.id })).projects;
  assert.equal(p.progress.step, "arrived");
  // Décocher la commande efface l'arrivée.
  await setBrandStep(shop, q.id, "Vitra", "ordered", false);
  [p] = (await loadOrders(shop, null, { quoteId: q.id })).projects;
  assert.equal(p.brands[0].orderedAt, null);
  assert.equal(p.brands[0].arrivedAt, null);
  await setBrandStep(shop, q.id, "Vitra", "arrived", true);

  assert.equal(await setDelivered("autre.local", q.id, true), false);
  await setDelivered(shop, q.id, true);
  [p] = (await loadOrders(shop, null, { quoteId: q.id })).projects;
  assert.equal(p.progress.step, "delivered");
  assert.ok(p.deliveredAt);
  // L'architecte ne voit que ses projets.
  assert.equal((await loadOrders(shop, null, { owner: u.id })).projects.length, 1);
  assert.equal((await loadOrders(shop, null, { owner: 999999 })).projects.length, 0);
  // Après acceptation, plus de retour sans accepter.
  await assert.rejects(
    () => sendFeedback(token, { name: "Anne", message: "Merci", choices: "{}" }),
    /déjà été acceptée/,
  );
  setMailTransport(null);
});

test("compte boutique : devis facturé au client, sans classe ; grille des matières", async () => {
  setMailTransport(async () => ({ sent: true as const, id: "x" }));
  const { listClasses, architectStatus } = await import("../../app/services/classes.server");
  assert.deepEqual(
    (await listClasses()).map((k) => `${k.name} ${k.discount}`),
    ["Lin 10", "Chêne 12", "Travertin 14", "Laiton 17", "Marbre 20"],
  );
  // Compte boutique dès la publication : le débiteur est figé à ce moment-là
  // (constat 68 ; avant, le type était lu à la contresignature).
  const { u, q, token } = await setup(true);
  assert.equal(await architectStatus(shop, u.id), null);
  await acceptProposal(token, {
    firstName: "Anne", lastName: "Dupont", terms: "on", firm: "on", remark: "",
    choices: JSON.stringify({}),
  });
  await signDecision(shop, q.id, { id: u.id, role: "architect", name: u.name }, { name: "Mikado", confirm: "on", seal: (await signPreview(shop, q.id, { id: u.id, role: "architect", name: u.name }))?.seal ?? "" });
  const d = await db.quoteDecision.findFirstOrThrow({ where: { quoteId: q.id } });
  assert.equal(JSON.parse(d.billing!).kind, "direct");
  setMailTransport(null);
});

async function signed() {
  const { u, q, token } = await setup();
  await acceptProposal(token, {
    firstName: "Anne", lastName: "Dupont", terms: "on", firm: "on", remark: "",
    choices: JSON.stringify({ groups: { g: "a" }, options: { opt: true } }),
  });
  const me = { id: u.id, role: "architect", name: u.name };
  await signDecision(shop, q.id, me, { name: "Archi", confirm: "on", seal: (await signPreview(shop, q.id, me))?.seal ?? "" });
  return { u, q };
}

// Audit, constats 36 et 72 : réception partielle par ligne, délai révisé avec
// cause et avis à l'architecte ; livraison revérifiée, motif exigé et journalisé.
test("réception partielle, délai révisé, livraison revérifiée", async () => {
  const { setReceived, setSchedule } = await import("../../app/services/orders.server");
  const sent: Mail[] = [];
  setMailTransport(async (m) => (sent.push(m), { sent: true as const, id: `x-${sent.length}` }));
  try {
    const { u, q } = await signed();
    await setBrandStep(shop, q.id, "Vitra", "ordered", true);
    let [p] = (await loadOrders(shop, null, { quoteId: q.id })).projects;
    const c = p.brands[0].lines.find((l) => l.name === "c")!;
    assert.equal(c.qty, 2);
    // Constat 37 : l'accès de la version acceptée suit la commande.
    assert.deepEqual(p.access, ["Étage : 3e", "Ascenseur : non", "Monte-meubles : nécessaire", "Stationnement : Zone de livraison"]);
    // Une chaise sur deux : partiel, pas arrivé.
    assert.equal(await setReceived(shop, q.id, "Vitra", c.key, 1), true);
    assert.equal(await setReceived(shop, q.id, "Vitra", "inconnue#0", 1), false);
    [p] = (await loadOrders(shop, null, { quoteId: q.id })).projects;
    assert.equal(p.brands[0].lines.find((l) => l.key === c.key)!.received, 1);
    assert.equal(p.brands[0].arrivedAt, null);
    // Au-delà de la quantité : borné.
    await setReceived(shop, q.id, "Vitra", c.key, 99);
    const a = p.brands[0].lines.find((l) => l.name === "a")!;
    await setReceived(shop, q.id, "Vitra", a.key, 1);
    [p] = (await loadOrders(shop, null, { quoteId: q.id })).projects;
    assert.ok(p.brands[0].arrivedAt, "toute la marque reçue : arrivée");
    await setReceived(shop, q.id, "Vitra", c.key, 1);
    [p] = (await loadOrders(shop, null, { quoteId: q.id })).projects;
    assert.equal(p.brands[0].arrivedAt, null, "réception corrigée : plus arrivé");

    // Délai : annoncé, puis révisé plus tard sans cause refusé, avec cause accepté et notifié.
    await setSchedule(shop, q.id, "Vitra", { expected: "2027-02-01" });
    await assert.rejects(() => setSchedule(shop, q.id, "Vitra", { revised: "2027-02-20", cause: "" }), /cause/);
    await setSchedule(shop, q.id, "Vitra", { revised: "2027-02-20", cause: "Rupture chez la marque" });
    [p] = (await loadOrders(shop, null, { quoteId: q.id })).projects;
    assert.equal(p.brands[0].revisedAt?.slice(0, 10), "2027-02-20");
    assert.equal(p.brands[0].delayCause, "Rupture chez la marque");
    const delay = sent.filter((m) => m.subject.startsWith("Arrivée repoussée au 20 février 2027"));
    assert.equal(delay.length, 1);
    assert.deepEqual(delay[0].to, [u.email]);
    assert.match(delay[0].text, /Vitra, pour « /);
    assert.match(delay[0].text, /Rupture chez la marque/);

    // Constat 72 : livraison alors que Vitra et Kvadrat ne sont pas arrivés.
    await assert.rejects(() => setDelivered(shop, q.id, true), /Pas encore arrivé chez Mikado Deco : Vitra, Kvadrat/);
    assert.equal((await db.quote.findUniqueOrThrow({ where: { id: q.id } })).deliveredAt, null);
    assert.equal(await setDelivered(shop, q.id, true, new Date(), { reason: "Livraison en deux fois, accord du client", actor: "user:1" }), true);
    const forced = await db.auditLog.findFirstOrThrow({ where: { kind: "delivery.forced", ref: String(q.id) } });
    assert.match(forced.detail, /Livraison en deux fois/);
    await setDelivered(shop, q.id, false);
    assert.ok(await db.auditLog.findFirst({ where: { kind: "delivery.unset", ref: String(q.id) } }));
  } finally {
    setMailTransport(null);
  }
});

// Audit, constat 76 : une commande ancienne non livrée reste visible derrière
// plus de cent livraisons récentes ; le total des livrés est compté sur l'ensemble.
test("plafond : commande ancienne visible, livrés comptés sur l'ensemble", async () => {
  const { DELIVERED_SHOWN } = await import("../../app/services/orders.server");
  const local = `cap-${Date.now()}.local`;
  const old = await createQuote(local, state());
  await db.quote.update({ where: { id: old.id }, data: { status: "converted", updatedAt: new Date("2025-01-01") } });
  const n = DELIVERED_SHOWN + 200;
  for (let i = 0; i < n; i += 50) {
    await Promise.all(
      Array.from({ length: Math.min(50, n - i) }, async () => {
        const q = await createQuote(local, state());
        await db.quote.update({ where: { id: q.id }, data: { status: "converted", deliveredAt: new Date() } });
      }),
    );
  }
  const o = await loadOrders(local, null);
  assert.ok(o.projects.some((p) => p.quoteId === old.id && !p.deliveredAt), "ancienne commande en attente visible");
  assert.equal(o.deliveredTotal, n);
  assert.equal(o.deliveredShown, DELIVERED_SHOWN);
  assert.equal(o.projects.filter((p) => p.deliveredAt).length, DELIVERED_SHOWN);
  // « Voir plus » (14/12/2026) : la page « Livrés » demande sa tranche.
  const t = await loadOrders(local, null, { delivered: 26 });
  assert.equal(t.projects.filter((p) => p.deliveredAt).length, 26);
  assert.ok(t.projects.some((p) => p.quoteId === old.id), "les projets en cours restent tous là");
});

// Constat 37 : après l'accord, un étage ou un supplément changé passe par une
// nouvelle version ; le devis accepté ne s'enregistre pas en place.
test("accès changé après accord : pas d'écriture en place", async () => {
  const { q } = await signed();
  const cur = await db.quote.findUniqueOrThrow({ where: { id: q.id } });
  // SAFETY: state est le QuoteState enregistré par le test.
  const s = JSON.parse(cur.state) as QuoteState;
  s.access = { ...s.access, floor: "5e" };
  await assert.rejects(() => saveQuote(shop, q.id, cur.version, s), /a changé/);
  const after = await db.quote.findUniqueOrThrow({ where: { id: q.id } });
  assert.equal(after.state, cur.state);
});
