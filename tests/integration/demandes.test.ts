import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import {
  addToBasket,
  basketVersion,
  importToBasket,
  listBasket,
  removeFromBasket,
  sendBasket,
} from "../../app/services/sample-basket.server";
import { answerRequest, createRequest, listFeed } from "../../app/services/requests.server";
import { setMailTransport } from "../../app/services/mail.server";

// Audit architecte du 15/12/2026 : panier d'échantillons en base (constat 11)
// et boîte « Demandes » (constat 18).
const shop = `demandes-${Date.now()}.local`;

const item = (n: number) => ({
  variantId: `gid://shopify/ProductVariant/${n}`,
  productId: `gid://shopify/Product/${n}`,
  vendor: "Kvadrat",
  title: `Tissu ${n}`,
  finish: "Gris",
  sku: "",
  image: "",
});

async function architect(tag: string) {
  return db.user.create({
    data: { email: `${tag}-${Date.now()}@test.be`, name: `Archi ${tag}`, role: "architect" },
  });
}

test("panier d'échantillons : gardé en base, repris du navigateur, envoyé puis vidé", async () => {
  const u = await architect("panier");
  assert.equal(await addToBasket(u.id, item(1)), "added");
  assert.equal(await addToBasket(u.id, item(1)), "already");
  assert.equal(await importToBasket(u.id, JSON.stringify([item(1), item(2)])), 1);
  await removeFromBasket(u.id, item(2).variantId);
  const basket = await listBasket(u.id);
  assert.deepEqual(basket.map((i) => i.title), ["Tissu 1"]);
  const form = { version: basketVersion(basket), project: "Villa", neededBy: "", delivery: "magasin", note: "" };
  const sent = await sendBasket(u.id, form);
  assert.ok(sent.ok);
  assert.deepEqual(await listBasket(u.id), []);
  const r = await db.sampleRequest.findFirstOrThrow({ where: { userId: u.id }, include: { items: true } });
  assert.equal(r.project, "Villa");
  assert.deepEqual(r.items.map((i) => i.variantId), [item(1).variantId]);
  assert.deepEqual(await sendBasket(u.id, form), {
    ok: false,
    error: "Aucun échantillon à demander.",
  });
});

test("deux onglets qui confirment le même panier ne créent qu’une demande", async () => {
  const u = await architect("deux-onglets");
  await addToBasket(u.id, item(1));
  const version = basketVersion(await listBasket(u.id));
  const form = { version, project: "Villa", neededBy: "", delivery: "magasin", note: "" };
  const sent = await Promise.all([sendBasket(u.id, form), sendBasket(u.id, form)]);
  assert.equal(sent.filter((r) => r.ok).length, 1);
  assert.equal(await db.sampleRequest.count({ where: { userId: u.id } }), 1);
  assert.deepEqual(await listBasket(u.id), []);
});

test("panier : une autre finition à nombre égal impose un nouveau récapitulatif", async () => {
  const u = await architect("panier-modifie");
  await addToBasket(u.id, item(1));
  const version = basketVersion(await listBasket(u.id));
  await removeFromBasket(u.id, item(1).variantId);
  await addToBasket(u.id, item(2));
  const form = { version, project: "", neededBy: "", delivery: "envoi", note: "" };
  const result = await sendBasket(u.id, form);
  assert.ok(!result.ok && "stale" in result);
  assert.equal((await sendBasket(u.id, { ...form, version: null })).ok, false);
  assert.equal(await db.sampleRequest.count({ where: { userId: u.id } }), 0);
  assert.deepEqual((await listBasket(u.id)).map((i) => i.variantId), [item(2).variantId]);
});

test("demandes : écrite, listée avec les échantillons, réponse relue", async () => {
  const u = await architect("demande");
  const other = await architect("autre");
  const id = await createRequest(shop, u, u.id, {
    kind: "delai",
    productId: "42",
    product: "Chaise Hal",
    quoteId: null,
    detail: "",
    message: "Livraison avant le 12 mars ?",
  });
  await createRequest(shop, u, u.id, {
    kind: "marque",
    productId: "",
    product: "",
    quoteId: null,
    detail: "Bolia",
    message: "",
  });
  assert.equal(await db.brandRequest.count({ where: { shop, userId: u.id, brand: "Bolia" } }), 1);
  assert.equal(await answerRequest(shop, id, { status: "answered", answer: "Trois semaines." }, "test"), true);
  const feed = await listFeed(shop, { userId: u.id, owner: u.id, admin: false });
  const row = feed.find((r) => r.key === `r${id}`);
  assert.equal(row?.state, "done");
  assert.equal(row?.answer, "Trois semaines.");
  assert.equal(feed.filter((r) => r.source === "request").length, 2);
  // Une autre personne ne voit pas ces demandes.
  const theirs = await listFeed(shop, { userId: other.id, owner: other.id, admin: false });
  assert.equal(theirs.length, 0);
});

test("demandes : la réponse part dans la langue de l'architecte", async () => {
  const u = await db.user.create({
    data: { email: `nl-${Date.now()}@test.be`, name: "Archi NL", role: "architect", locale: "nl" },
  });
  const id = await createRequest(shop, u, u.id, {
    kind: "prix",
    productId: "",
    product: "Tafel",
    quoteId: null,
    detail: "",
    message: "Kan het in eik?",
  });
  const sent: { to: string[]; subject: string; text: string }[] = [];
  setMailTransport(async (m) => (sent.push(m), { sent: true, id: "sim" }));
  try {
    await answerRequest(shop, id, { status: "answered", answer: "Ja." }, "test");
  } finally {
    setMailTransport(null);
  }
  const m = sent.find((x) => x.to.includes(u.email))!;
  assert.equal(m.subject, "Beantwoord · Prijs of afwerking · Tafel");
  assert.match(m.text, /Mijn aanvragen bekijken/);
  assert.doesNotMatch(m.text, /Voir mes demandes/);
});
