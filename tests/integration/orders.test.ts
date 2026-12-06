import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import { emptyQuote, lineSchema, type QuoteState } from "../../app/domain/quote";
import { createQuote } from "../../app/services/quotes.server";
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
  applyFeedback,
  feedbackForShare,
  quoteFeedbacks,
  sendFeedback,
} from "../../app/services/feedback.server";

const shop = `orders-${Date.now()}.local`;
const line = (id: string, price: number, extra: object = {}) =>
  lineSchema.parse({ id, name: id, qty: 1, price, discount: 0, vatRate: 21, sourcePrice: price, ...extra });

function state(): QuoteState {
  const s = emptyQuote();
  s.project = "Maison test";
  s.client = "Anne Dupont";
  // Conditions essentielles fixées : l'offre peut être acceptée ferme (constat 29).
  Object.assign(s, { payment: "full", terms: "Comptant à la commande", delivery: "Livraison sous 6 semaines",
    shipping: { ...s.shipping, address1: "Rue Haute 1", city: "Bruxelles", zip: "1000" } });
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
  await saveFirm(u.id, { name: "Atelier", legalForm: "PP", address: "Rue 1", vat: "BE1", phone: "", email: "", website: "" });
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
  assert.match(mails[1].text, /propose ces changements/);
  await db.quoteFeedback.deleteMany({ where: { quoteId: q.id, message: "" } });
  mails.pop();

  const [fb] = await quoteFeedbacks(q.id);
  assert.equal(fb.current, true);
  assert.deepEqual(fb.changes, ["Préfère b à a", "Ajoute l'option opt"]);
  const share = await db.quoteShare.findFirstOrThrow({ where: { quoteId: q.id } });
  assert.equal((await feedbackForShare(share.id))?.name, "Anne");

  // L'architecte reprend ses choix dans le devis en cours.
  await assert.rejects(() => applyFeedback("autre.local", q.id, 1, fb.id), /introuvable/);
  const v = await applyFeedback(shop, q.id, 1, fb.id);
  const saved = JSON.parse((await db.quote.findUniqueOrThrow({ where: { id: q.id } })).state);
  assert.equal(v, 2);
  assert.equal(saved.groups[0].selected, "b");
  assert.equal(saved.extras.find((e: { id: string }) => e.id === "opt").selected, true);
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
