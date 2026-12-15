import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import { errorFields } from "../../app/domain/fields";
import { emptyQuote, type QuoteState } from "../../app/domain/quote";
import { demoLines } from "../../app/services/shopify-api.server";
import { createQuote, saveQuote } from "../../app/services/quotes.server";
import { publishQuote } from "../../app/services/conversion.server";
import { saveFirm } from "../../app/services/firm.server";
import {
  activeShare,
  createShare,
  hashToken,
  resolveShare,
  revokeShares,
  sharePdf,
} from "../../app/services/share.server";

const shop = `share-${Date.now()}.local`;

function state(price = demoLines[0].price): QuoteState {
  const s = emptyQuote();
  s.client = "Anne Dupont";
  s.groups = [
    {
      id: "g",
      syncQty: true,
      sectionId: "s",
      section: "Salon",
      selected: "a",
      items: [{ ...demoLines[0], id: "a", price }],
    },
  ];
  return s;
}

async function ready(id: number, version: number) {
  await publishQuote(shop, id, version, null);
  await db.revision.update({
    where: { quoteId_version: { quoteId: id, version } },
    data: { pdfGeneratedAt: new Date(), pdf: Buffer.from("pdf") },
  });
}

test("lien en ligne : au nom du cabinet, prix figés, un seul lien actif", async () => {
  const u = await db.user.create({
    data: { email: `archi-${Date.now()}@test.be`, name: "Archi", role: "architect" },
  });
  const q = await createQuote(shop, state(), u.id);
  // Sans fiche cabinet complète, pas de révision au nom de Mikado Deco.
  await assert.rejects(() => publishQuote(shop, q.id, 1, null), /Mon bureau/);
  await saveFirm(u.id, {
    name: "Atelier Test",
    legalForm: "SRL",
    rpm: "Bruxelles",
    iban: "BE68 5390 0754 7034",
    address: "Rue Test 1, 1180 Uccle",
    vat: "BE0123456789",
    phone: "",
    email: "",
    website: "",
  });
  await ready(q.id, 1);
  await assert.rejects(() => createShare(shop, q.id, 2, u.id), /changé/);

  const first = await createShare(shop, q.id, 1, u.id);
  assert.match(first.token, /^[A-Za-z0-9_-]{43}$/);
  const row = await db.quoteShare.findFirstOrThrow({ where: { quoteId: q.id } });
  assert.equal(row.tokenHash, hashToken(first.token));
  assert.ok(!JSON.stringify(row).includes(first.token), "jeton jamais en base");

  const open = await resolveShare(first.token);
  assert.equal(open.status, "open");
  if (open.status !== "open") return;
  // Forme juridique après le nom, mentions légales sous le numéro (CSA 2:20).
  assert.equal(open.seller?.name, "Atelier Test SRL");
  assert.deepEqual(open.seller?.legal, ["RPM Bruxelles", "IBAN BE68 5390 0754 7034"]);
  assert.equal(open.seller?.kind, "firm");
  assert.equal(open.seller?.email, "", "pas d'e-mail Mikado sur l'offre du cabinet");
  const frozen = open.state.groups[0].items[0].price;

  // Le brouillon change : le lien garde la révision figée.
  await saveQuote(shop, q.id, 1, state(frozen + 5000));
  const again = await resolveShare(first.token);
  assert.equal(again.status === "open" && again.state.groups[0].items[0].price, frozen);
  assert.equal((await activeShare(q.id))?.views, 2);
  assert.equal((await activeShare(q.id))?.version, 1);

  // Audit du 12/12 : figer une nouvelle révision ferme le lien de l'ancienne.
  // Le client y lit qu'elle est remplacée, par quelle révision, et ne peut
  // plus l'accepter ; l'architecte le voit sur son écran.
  assert.equal((await sharePdf(first.token))?.bytes.toString(), "pdf");
  await ready(q.id, 2);
  assert.equal(await sharePdf(first.token), null, "ancien lien : plus de PDF");
  const replaced = await resolveShare(first.token);
  assert.equal(replaced.status, "closed");
  assert.deepEqual("replaced" in replaced && replaced.replaced, { shown: 1, current: 2 });
  assert.equal((await activeShare(q.id))?.replaced, true);
  assert.equal((await activeShare(q.id))?.publishedNumber, 1);
  // Un nouveau lien remplace l'ancien.
  const second = await createShare(shop, q.id, 2, u.id);
  assert.equal((await activeShare(q.id))?.replaced, false);
  assert.equal((await resolveShare(second.token)).status, "open");
  assert.equal(await db.quoteShare.count({ where: { quoteId: q.id, revokedAt: null } }), 1);

  await revokeShares(shop, q.id);
  const withdrawn = await resolveShare(second.token);
  assert.equal(withdrawn.status, "closed");
  assert.equal("replaced" in withdrawn && withdrawn.replaced, null, "retiré, pas remplacé");
  assert.equal(await activeShare(q.id), null);
  assert.equal((await resolveShare("x".repeat(43))).status, "unknown");
  assert.equal((await resolveShare("../../etc")).status, "unknown");

  // Expiré : le lien dit pourquoi il ne s'ouvre plus.
  const third = await createShare(shop, q.id, 2, u.id);
  await db.quoteShare.updateMany({
    where: { quoteId: q.id, revokedAt: null },
    data: { expiresAt: new Date(Date.now() - 1000) },
  });
  assert.equal((await resolveShare(third.token)).status, "expired");
});

test("devis de Mikado Deco : émis au nom de Mikado Deco, sans fiche cabinet", async () => {
  const q = await createQuote(shop, state());
  await ready(q.id, 1);
  const { token } = await createShare(shop, q.id, 1, null);
  const open = await resolveShare(token, false);
  assert.equal(open.status === "open" && open.seller?.kind, "mikado");
});

// Audit, constat 25 : archiver ou supprimer retire le lien ; restaurer ne le
// rouvre jamais. Page, PDF et accord restent fermés ; un nouveau partage est
// volontaire.
async function sharedQuote() {
  const u = await db.user.create({ data: { email: `arch-${Date.now()}-${Math.random()}@test.be`, name: "Archi", role: "architect" } });
  await saveFirm(u.id, { name: "Atelier Lien", legalForm: "SRL", address: "Rue 1", vat: "BE0123456789", phone: "", email: "", website: "", iban: "BE68539007547034" });
  const q = await createQuote(shop, state(), u.id);
  await ready(q.id, 1);
  const { token } = await createShare(shop, q.id, 1, u.id);
  return { q, token, u };
}

test("archives et corbeille : le lien client se ferme et ne se rouvre pas", async () => {
  const { archiveQuote, unarchiveQuote } = await import("../../app/services/quotes.server");
  // Ancienne corbeille : le statut seul, plus aucun geste n'y met un devis.
  const trash = async (shop: string, id: number, _version?: number) => {
    await db.quote.update({ where: { id }, data: { status: "deleted" } });
    await db.quoteShare.updateMany({ where: { quoteId: id, revokedAt: null }, data: { revokedAt: new Date() } });
  };
  const { resolveShare: resolve, sharePdf: pdfOf, createShare: share } = await import("../../app/services/share.server");
  const { acceptProposal } = await import("../../app/services/decision.server");
  for (const [put, back] of [[archiveQuote, unarchiveQuote], [trash, unarchiveQuote]] as const) {
    const { q, token, u } = await sharedQuote();
    assert.equal((await resolve(token, false)).status, "open");
    const v = (await db.quote.findUniqueOrThrow({ where: { id: q.id } })).version;
    await put(shop, q.id, v);
    assert.equal((await resolve(token, false)).status, "closed");
    assert.equal(await pdfOf(token), null);
    await back(shop, q.id, v);
    assert.equal((await resolve(token, false)).status, "closed", "restaurer ne rouvre pas l'ancien lien");
    assert.equal(await pdfOf(token), null);
    await assert.rejects(() => acceptProposal(token, { firstName: "A", lastName: "B", terms: "on", firm: "on", remark: "", choices: "{}" }), /Lien périmé/);
    const fresh = await share(shop, q.id, 1, u.id);
    assert.equal((await resolve(fresh.token, false)).status, "open", "nouveau partage volontaire");
  }
});

// Constat 23 (15/12/2026) : « Annuler » juste après l'archivage rouvre le lien.
test("archiver puis annuler : le devis revient, son lien client aussi", async () => {
  const { archiveQuote, unarchiveQuote } = await import("../../app/services/quotes.server");
  const { q, token } = await sharedQuote();
  const v = (await db.quote.findUniqueOrThrow({ where: { id: q.id } })).version;
  await archiveQuote(shop, q.id, v);
  assert.equal((await resolveShare(token, false)).status, "closed");
  await unarchiveQuote(shop, q.id, v, { undo: true });
  assert.equal((await db.quote.findUniqueOrThrow({ where: { id: q.id } })).status, "draft");
  assert.equal((await resolveShare(token, false)).status, "open", "annuler rouvre le lien fermé par l'archivage");
});

// Un devis de l'ancienne corbeille se restaure comme un devis archivé.
test("ancienne corbeille : restaurée par « Restaurer »", async () => {
  const { unarchiveQuote } = await import("../../app/services/quotes.server");
  const { q } = await sharedQuote();
  const v = (await db.quote.findUniqueOrThrow({ where: { id: q.id } })).version;
  await db.quote.update({ where: { id: q.id }, data: { status: "deleted" } });
  await unarchiveQuote(shop, q.id, v);
  assert.equal((await db.quote.findUniqueOrThrow({ where: { id: q.id } })).status, "draft");
});

// Audit, constat 21 : l'écran ne casse pas un lien vivant sans confirmation,
// et sait si le lien a été copié depuis sa création.
test("remplacer un lien vivant se confirme ; la copie est notée une fois", async () => {
  const { markShareCopied } = await import("../../app/services/share.server");
  const { q, token, u } = await sharedQuote();
  assert.equal((await activeShare(q.id))?.copiedAt, null);
  await markShareCopied(shop, q.id);
  const first = (await activeShare(q.id))?.copiedAt;
  assert.ok(first);
  // Constat 2 (15/12/2026) : copier le lien marque la version envoyée.
  const sent = await db.revision.findUnique({ where: { quoteId_version: { quoteId: q.id, version: 1 } }, select: { sentAt: true } });
  assert.ok(sent?.sentAt, "copier le lien vaut envoi");
  await new Promise((r) => setTimeout(r, 5));
  await markShareCopied(shop, q.id);
  assert.equal((await activeShare(q.id))?.copiedAt, first, "première copie gardée");
  await assert.rejects(() => markShareCopied("autre.local", q.id), /introuvable/);

  await assert.rejects(() => createShare(shop, q.id, 1, u.id, false), /Confirmez son remplacement/);
  assert.equal((await resolveShare(token, false)).status, "open", "refus : l'ancien lien vit toujours");
  const next = await createShare(shop, q.id, 1, u.id, true);
  const old = await resolveShare(token, false);
  assert.equal(old.status, "closed");
  // Même révision, nouveau lien : remplacé, sans révision plus récente.
  assert.deepEqual("replaced" in old && old.replaced, { shown: 1, current: null });
  assert.equal((await resolveShare(next.token, false)).status, "open");
  assert.equal((await activeShare(q.id))?.copiedAt, null, "nouveau lien : pas encore copié");

  // Lien expiré : un nouveau lien ne demande pas de confirmation.
  await db.quoteShare.updateMany({
    where: { quoteId: q.id, revokedAt: null },
    data: { expiresAt: new Date(Date.now() - 1000) },
  });
  const fresh = await createShare(shop, q.id, 1, u.id, false);
  assert.equal((await resolveShare(fresh.token, false)).status, "open");
});

// Relecture du 15/12/2026 : « Partager › E-mail » remplace le lien puis
// l'envoie. Si l'envoi échoue, le nouveau lien est le seul valable et
// l'écran le dit.
test("partager par e-mail : envoi refusé, le nouveau lien reste à copier", async () => {
  const { createAndSendShare } = await import("../../app/services/share-mail.server");
  const { q, token, u } = await sharedQuote();
  // Le client du devis n'a pas d'e-mail : l'envoi est refusé.
  const r = await createAndSendShare(shop, q.id, 1, u.id, "https://pro.test", "Bonjour");
  assert.equal(r.sent, false);
  if (r.sent) return;
  assert.equal(r.replaced, true, "l'ancien lien était actif");
  assert.match(String(errorFields(r.error).message), /e-mail du client/);
  assert.equal((await resolveShare(token, false)).status, "closed", "l'ancien lien est fermé");
  const fresh = r.url.split("/d/")[1];
  assert.match(r.url, /^https:\/\/pro\.test\/d\//);
  assert.equal((await resolveShare(fresh, false)).status, "open", "le nouveau lien s'ouvre");
  assert.equal((await activeShare(q.id))?.mailedAt, null, "rien n'est noté envoyé");

  // Sans lien actif, rien n'est fermé : l'écran ne parle pas d'ancien lien.
  await revokeShares(shop, q.id);
  const again = await createAndSendShare(shop, q.id, 1, u.id, "https://pro.test", "");
  assert.equal(!again.sent && again.replaced, false);
});

// Relecture du tour 4 : la raison est dite une fois, « Copiez le lien » aussi.
test("partager par e-mail : service d'envoi muet, un seul message lisible", async () => {
  const { createAndSendShare, shareSendFailure } = await import("../../app/services/share-mail.server");
  const { setMailTransport } = await import("../../app/services/mail.server");
  const { translate } = await import("../../app/i18n/core");
  const { q, u } = await sharedQuote();
  const s = { ...state(), email: "client@mikadodeco.be" };
  const v = await saveQuote(shop, q.id, 1, s);
  await ready(q.id, v);
  setMailTransport(async () => ({ sent: false, reason: "network" }));
  let r;
  try {
    r = await createAndSendShare(shop, q.id, v, u.id, "https://pro.test", "");
  } finally {
    setMailTransport(null);
  }
  assert.equal(r.sent, false);
  if (r.sent) return;
  const f = shareSendFailure(r);
  const shown = (lang: "fr" | "nl" | "en") =>
    translate(lang, f.error, { reason: translate(lang, f.reason) });
  assert.equal(
    shown("fr"),
    "Le lien est créé, mais l’e-mail n’est pas parti. Le service d'envoi n'a pas répondu. Copiez le lien ci-dessous.",
  );
  assert.equal(shown("fr").match(/[Cc]opiez/g)?.length, 1);
  assert.equal(
    shown("en"),
    "The link has been created, but the email was not sent. The sending service did not respond. Copy the link below.",
  );
  assert.doesNotMatch(shown("nl"), /e-mail n|Copiez/);
});

// Relecture du 15/12/2026 : le panneau « Proposition en ligne » n'existe
// plus ; l'e-mail à l'architecte renvoie vers « Partager ».
test("ancien lien : l'architecte est prévenu et renvoyé vers « Partager »", async () => {
  const { askForNewLink } = await import("../../app/services/share-mail.server");
  const { setMailTransport } = await import("../../app/services/mail.server");
  const { q, token, u } = await sharedQuote();
  await createShare(shop, q.id, 1, u.id, true);
  const outbox: { to: string[]; subject: string; text?: string; html?: string }[] = [];
  setMailTransport(async (mail) => {
    outbox.push(mail);
    return { sent: true, id: `sim-${outbox.length}` };
  });
  try {
    await askForNewLink(token);
  } finally {
    setMailTransport(null);
  }
  assert.equal(outbox.length, 1);
  assert.deepEqual(outbox[0].to, [u.email]);
  assert.match(outbox[0].text ?? "", /Envoyez-le depuis « Partager »\./);
  assert.doesNotMatch(`${outbox[0].text}${outbox[0].html}`, /Proposition en ligne/);
});
