import test from "node:test";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { PDFDocument } from "pdf-lib";
import db from "../../app/db.server";
import { emptyQuote, lineSchema, type QuoteState } from "../../app/domain/quote";
import { archiveQuote, createQuote, unarchiveQuote } from "../../app/services/quotes.server";
import { publishQuote } from "../../app/services/conversion.server";
import { saveFirm } from "../../app/services/firm.server";
import { createShare } from "../../app/services/share.server";
import { setMailTransport, type Mail } from "../../app/services/mail.server";
import { confirmWithCode, requestAcceptance } from "../../app/services/acceptance-confirm.server";
import { CODE_ATTEMPTS } from "../../app/domain/acceptance-confirm";
import { checkAcceptance, recordAcceptance } from "../../app/services/decision.server";

// Chemins trouvés par le model checker (verification/devis, skill
// verifier-devis), rejoués sur le vrai code et une vraie base. Chaque test
// interrompt une transaction au point où le modèle place l'autre action.
const shop = `verif-${Date.now()}.local`;
const CLIENT_EMAIL = "anne.dupont@example.test";

const line = (id: string, price: number) =>
  lineSchema.parse({ id, name: id, qty: 1, price, discount: 0, vatRate: 21, sourcePrice: price });

function state(): QuoteState {
  const s = emptyQuote();
  return {
    ...s,
    client: "Anne Dupont",
    email: CLIENT_EMAIL,
    payment: "full",
    terms: "Comptant à la commande",
    delivery: "Livraison sous 6 semaines",
    shipping: { ...s.shipping, address1: "Rue Haute 1", city: "Bruxelles", zip: "1000" },
    groups: [
      { id: "g", section: "Salon", sectionId: "s", selected: "a", syncQty: true, items: [line("a", 100000)] },
    ],
  };
}

async function freeze(quoteId: number, version: number) {
  await publishQuote(shop, quoteId, version, null);
  const doc = await PDFDocument.create();
  doc.addPage();
  await db.revision.update({
    where: { quoteId_version: { quoteId, version } },
    data: { pdfGeneratedAt: new Date(), pdf: Buffer.from(await doc.save()) },
  });
}

async function setup() {
  const u = await db.user.create({
    data: { email: `v-${Date.now()}-${Math.random()}@test.be`, name: "Archi Test", role: "architect" },
  });
  await saveFirm(u.id, { name: "Atelier", legalForm: "PP", legacyAddress: "Rue 1", vat: "BE1", phone: "", email: "", website: "", iban: "BE68539007547034" });
  const q = await createQuote(shop, state(), u.id);
  await freeze(q.id, 1);
  const { token } = await createShare(shop, q.id, 1, u.id);
  return { u, q, token };
}

const form = {
  firstName: "Anne",
  lastName: "Dupont",
  terms: "on",
  firm: "on",
  remark: "",
  choices: "{}",
};

/** Accord du client dont la transaction s'arrête, verrou du devis pris, le temps que `during` démarre. */
async function acceptWhile<T>(token: string, during: () => Promise<T>): Promise<void> {
  const { share, input, f } = await checkAcceptance(token, form);
  let other: Promise<{ ok: boolean }> = Promise.resolve({ ok: true });
  await recordAcceptance(share, input, f, {}, {
    claim: async () => {
      other = during().then(
        (v) => ({ ok: true, v }),
        (e) => ({ ok: false, e }),
      );
      await sleep(500);
      return { email: CLIENT_EMAIL, requestedAt: new Date() };
    },
  });
  await other;
}

test("NoSignatureOnReplacedLink : un nouveau lien pendant la signature ne remplace pas la proposition signée", async () => {
  const { u, q, token } = await setup();
  // L'architecte renvoie un lien (remplacement confirmé) pendant que le client signe.
  await acceptWhile(token, () => createShare(shop, q.id, 1, u.id));
  const decision = await db.quoteDecision.findFirstOrThrow({ where: { quoteId: q.id } });
  const signed = await db.quoteShare.findUniqueOrThrow({ where: { id: decision.shareId! } });
  assert.equal(signed.replacedAt, null, "le lien signé a été remplacé par la révision suivante");
  const open = await db.quoteShare.count({ where: { quoteId: q.id, revokedAt: null, id: { not: signed.id } } });
  assert.equal(open, 0, "OnlySignedLinkOpen : un autre lien reste ouvert après l'accord");
});

test("LostMeansNoOrder : un devis déclaré perdu pendant la signature n'est pas compté perdu", async () => {
  const { q, token } = await setup();
  await acceptWhile(token, () => archiveQuote(shop, q.id, 1, { reason: "price", note: "" }));
  await sleep(200);
  const after = await db.quote.findUniqueOrThrow({ where: { id: q.id } });
  const live = await db.quoteDecision.count({ where: { quoteId: q.id, status: { in: ["accepted", "signed", "invoiced"] } } });
  assert.equal(live, 1);
  assert.equal(after.lostReason, null, "devis accepté compté perdu");
});

test("LostMeansNoOrder : perdu, archivé puis restauré, le devis n'est plus perdu", async () => {
  const { q } = await setup();
  await archiveQuote(shop, q.id, 1, { reason: "price", note: "" });
  await unarchiveQuote(shop, q.id, 1);
  const after = await db.quote.findUniqueOrThrow({ where: { id: q.id } });
  assert.equal(after.status, "draft");
  assert.equal(after.lostReason, null, "brouillon actif encore compté perdu");
});

test("AttemptsCapped : des codes faux envoyés en même temps ne dépassent pas CODE_ATTEMPTS", async (t) => {
  const sent: Mail[] = [];
  setMailTransport(async (m) => (sent.push(m), { sent: true, id: `sim-${sent.length}` }));
  t.after(() => setMailTransport(null));
  const { token } = await setup();
  await requestAcceptance(token, form);
  // Code groupé par trois dans l'e-mail, « 246 810 » (audit du 15/12/2026).
  const hit = /(?<!\d)(\d{3}) (\d{3})(?!\d)/.exec(sent[0].text)!;
  const code = hit[1] + hit[2];
  const req = await db.acceptanceRequest.findFirstOrThrow({ where: { email: CLIENT_EMAIL }, orderBy: { id: "desc" } });
  // Toutes les requêtes lisent la demande avant qu'une seule note son essai.
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const holder = db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "AcceptanceRequest" WHERE id = ${req.id} FOR UPDATE`;
    await gate;
  }, { timeout: 20_000 });
  await sleep(100);
  const n = CODE_ATTEMPTS + 2;
  const wrong = Array.from({ length: n }, (_, i) => String((Number(code) + 1 + i) % 1_000_000).padStart(6, "0"));
  const tries = wrong.map((c) => confirmWithCode(token, c).then(() => "signé", (e: Error) => e.message));
  await sleep(1500);
  release();
  await holder;
  const answers = await Promise.all(tries);
  const compared = answers.filter((a) => /ne correspond pas|Trop d'essais/.test(a)).length;
  assert.ok(compared <= CODE_ATTEMPTS, `${compared} codes comparés pour ${CODE_ATTEMPTS} essais permis : ${answers.join(" | ")}`);
});
