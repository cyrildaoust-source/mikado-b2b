import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import { setMailTransport, type Mail } from "../../app/services/mail.server";
import {
  createReferralRequest,
  dismissRequest,
  ensureReferralCode,
  findReferrer,
  inviteFromRequest,
  referralAdmin,
  referralOverview,
  createStatements,
  setReferrer,
} from "../../app/services/referral.server";
import { addCredit, markPaid } from "../../app/services/decision.server";
import { setViesLookup } from "../../app/services/vies.server";
import { createShare } from "../../app/services/share.server";
import {
  confirmIdentity,
  identityVerified,
  IdentityPending,
} from "../../app/services/identity.server";

const shop = `referral-${Date.now()}.local`;
const mail = () => `r-${Date.now()}-${Math.random()}@test.be`;

/** Numéro belge valide et neuf à chaque appel. */
function vat() {
  const head = String(Math.floor(Math.random() * 9e7) + 1e6).padStart(8, "0");
  return `BE0${head.slice(0, 7)}${String(97 - (Number(`0${head.slice(0, 7)}`) % 97)).padStart(2, "0")}`;
}
// Par défaut le registre se tait : la demande attend Mikado Deco.
setViesLookup(async () => ({ status: "unavailable", reason: "test" }));

/** Demande restée ouverte (d'avant le 13/12/2026, ou numéro déjà connu). */
async function openRequest(
  referrer: { id: number } | null,
  d: { name: string; firm: string; email: string },
) {
  return db.referralRequest.create({
    data: { ...d, vat: vat(), referrerId: referrer?.id ?? null, note: "test" },
  });
}

async function architect(name = "Claire Parrain") {
  return db.user.create({ data: { email: mail(), name, role: "architect" } });
}

test("lien : un code stable par compte, refusé une fois l'accès retiré", async () => {
  const p = await architect();
  const code = await ensureReferralCode(p.id);
  assert.equal(await ensureReferralCode(p.id), code);
  assert.equal((await findReferrer(code))?.id, p.id);
  assert.equal(await findReferrer("zzzzzzzz"), null);
  await db.user.update({ where: { id: p.id }, data: { active: false } });
  assert.equal(await findReferrer(code), null);
});

test("demande, accès créé, filleul relié et commission sur ses devis", async () => {
  const sent: Mail[] = [];
  setMailTransport(async (m) => {
    sent.push(m);
    return { sent: true, id: "x" };
  });
  try {
    const p = await architect();
    const email = mail();
    // Depuis le 13/12/2026, seule une demande au numéro déjà connu attend
    // Mikado Deco ; une demande restée ouverte d'avant se traite comme ici.
    await openRequest(p, { name: "Marc Filleul", firm: "Atelier M", email });

    let view = await referralOverview(shop, p.id);
    assert.equal(view.filleuls.length, 1);
    assert.equal(view.filleuls[0].stage, "request");

    const admin = await referralAdmin(shop);
    const req = admin.requests.find((x) => x.email === email)!;
    assert.equal(req.referrer?.id, p.id);
    const { user, token, mailed } = await inviteFromRequest(req.id);
    assert.ok(token.length > 20);
    // Constat 89 : le lien part au demandeur, avec la référence de sa demande.
    assert.equal(mailed, true);
    const invited = sent.at(-1)!;
    assert.deepEqual(invited.to, [email]);
    assert.match(invited.subject, new RegExp(`demande n° ${req.id}`));
    assert.ok(invited.text.includes(`/invitation/${token}`));
    assert.equal(user.referredById, p.id);
    assert.equal((await db.firmProfile.findUnique({ where: { userId: user.id } }))?.name, "Atelier M");
    await assert.rejects(() => inviteFromRequest(req.id), /déjà traitée/);
    // Un compte existant ne redemande pas d'accès : réponse neutre (constat 64),
    // aucune demande créée.
    const before = await db.referralRequest.count({ where: { email } });
    assert.equal((await createReferralRequest(p, { name: "Marc", firm: "Atelier M", email, vat: vat() }, "10.0.0.2")).outcome, "known");
    assert.equal(await db.referralRequest.count({ where: { email } }), before);

    // Deux devis du filleul : un contresigné, un facturé.
    for (const [status, merchandisePro] of [["signed", 100000], ["invoiced", 50000]] as const) {
      const q = await db.quote.create({
        data: { shop, title: "Projet", customer: "", state: "{}", ownerId: user.id },
      });
      const rev = await db.revision.create({
        data: { quoteId: q.id, version: 1, state: "{}" },
      });
      await db.quoteDecision.create({
        data: {
          quoteId: q.id,
          revisionId: rev.id,
          status,
          choices: "{}",
          clientFirstName: "A",
          clientLastName: "B",
          net: 0,
          tax: 0,
          gross: 0,
          deadline: new Date(),
          architectSignedAt: new Date(),
          billing: JSON.stringify({ kind: "architect", merchandisePro }),
        },
      });
    }
    view = await referralOverview(shop, p.id);
    const f = view.filleuls[0];
    assert.equal(f.stage, "invited");
    // Facturé mais pas payé : tout est encore à venir.
    assert.equal(f.pending, 3000);
    assert.equal(f.earned, 0);
    assert.equal(view.open, 0);

    const invoiced = await db.quoteDecision.findFirstOrThrow({
      where: { status: "invoiced", quote: { shop, ownerId: user.id } },
    });
    const signed = await db.quoteDecision.findFirstOrThrow({
      where: { status: "signed", quote: { shop, ownerId: user.id } },
    });
    const today = new Date().toISOString().slice(0, 10);
    await assert.rejects(() => markPaid(shop, signed.id, null, today), /facture émise/);
    await assert.rejects(() => markPaid(shop, invoiced.id, null, "2999-01-01"), /futur/);
    await markPaid(shop, invoiced.id, null, today);
    await assert.rejects(() => markPaid(shop, invoiced.id, null, today), /déjà noté/);
    view = await referralOverview(shop, p.id);
    assert.equal(view.earned, 1000);
    assert.equal(view.pending, 2000);
    assert.equal(view.open, 1000);

    // Premier relevé : 10 €, figé. Le suivant ne reprend rien.
    const mine = async () =>
      (await createStatements(shop, new Date(), null)).filter((m) => m.referrerId === p.id);
    const [st] = await mine();
    assert.equal(st.total, 1000);
    assert.match(st.number, /^PAR-\d{4}-\d{3}$/);
    assert.deepEqual(await mine(), []);
    assert.equal((await referralOverview(shop, p.id)).open, 0);

    // Un relevé ne se modifie pas.
    const row = await db.referralStatement.findUniqueOrThrow({ where: { number: st.number } });
    await assert.rejects(() => db.referralStatement.update({ where: { id: row.id }, data: { total: 5 } }), /figé/);
    await assert.rejects(() => db.referralStatementLine.deleteMany({ where: { statementId: row.id } }), /figées/);

    // Avoir de 250 € après le relevé : -5 € au relevé suivant ; pas plus que facturé.
    await assert.rejects(() => addCredit(shop, invoiced.id, 60000), /dépasseraient/);
    await addCredit(shop, invoiced.id, 25000);
    assert.equal((await referralOverview(shop, p.id)).open, -500);
    const [credited] = await mine();
    assert.equal(credited.total, -500);
  } finally {
    setMailTransport(null);
  }
});

test("écarter une demande, relier à la main, pas de boucle", async () => {
  const sent: Mail[] = [];
  setMailTransport(async (m) => (sent.push(m), { sent: true, id: "x" }));
  try {
    const a = await architect("A");
    const b = await architect("B");
    const zoe = mail();
    await openRequest(a, { name: "Zoé", firm: "Studio Z", email: zoe });
    const req = (await referralAdmin(shop)).requests.find((r) => r.referrer?.id === a.id)!;
    // Constat 89 : le refus est annoncé au demandeur, avec sa référence.
    assert.deepEqual(await dismissRequest(req.id), { mailed: true });
    assert.deepEqual(sent.at(-1)!.to, [zoe]);
    assert.match(sent.at(-1)!.subject, new RegExp(`n° ${req.id}`));
    await assert.rejects(() => dismissRequest(req.id), /déjà traitée/);
    // Demande abusive : écartée sans message.
    await openRequest(a, { name: "Spam", firm: "Spam", email: mail() });
    const spam = (await referralAdmin(shop)).requests.find((r) => r.name === "Spam")!;
    const before = sent.length;
    assert.deepEqual(await dismissRequest(spam.id, false), { mailed: false });
    assert.equal(sent.length, before);

    assert.equal(await setReferrer(b.id, a.id), "changed");
    // Le même lien une seconde fois : rien ne change, et la page le dit.
    assert.equal(await setReferrer(b.id, a.id), "unchanged");
    assert.equal((await db.user.findUniqueOrThrow({ where: { id: b.id } })).referredById, a.id);
    await assert.rejects(() => setReferrer(a.id, b.id), /boucle/);
    await assert.rejects(() => setReferrer(a.id, a.id), /propre parrain/);
    await setReferrer(b.id, null);
    assert.equal((await db.user.findUniqueOrThrow({ where: { id: b.id } })).referredAt, null);

    // Même numéro de TVA : un cabinet ne se parraine pas lui-même.
    await db.firmProfile.create({ data: { userId: a.id, name: "Cabinet", vat: "BE 0123.456.789" } });
    await db.firmProfile.create({ data: { userId: b.id, name: "Cabinet bis", vat: "0123456789" } });
    await assert.rejects(() => setReferrer(b.id, a.id), /même numéro de tva/);
  } finally {
    setMailTransport(null);
  }
});

test("demandes limitées à 5 par heure depuis une même adresse", async () => {
  setMailTransport(async () => ({ sent: true, id: "x" }));
  try {
    const p = await architect();
    const ip = `10.9.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
    for (let i = 0; i < 5; i++)
      await createReferralRequest(p, { name: `N${i}`, firm: "Studio F", email: mail(), vat: vat() }, ip);
    await assert.rejects(
      () => createReferralRequest(p, { name: "N6", firm: "Studio F", email: mail(), vat: vat() }, ip),
      /Trop de demandes/,
    );
  } finally {
    setMailTransport(null);
  }
});

test("TVA active et neuve : accès ouvert tout seul, relié au parrain", async () => {
  const sent: Mail[] = [];
  setMailTransport(async (m) => {
    sent.push(m);
    return { sent: true, id: "x" };
  });
  setViesLookup(async () => ({ status: "valid", name: "SRL ATELIER NORD", address: "Rue Haute 1, 1000 Bruxelles" }));
  try {
    const p = await architect();
    const email = mail();
    const number = vat();
    const r = await createReferralRequest(
      p,
      { firstName: "Léa", lastName: "Nord", firm: "Atelier Nord", email, vat: number.slice(2) },
      "",
    );
    assert.equal(r.outcome, "opened");
    const u = await db.user.findUniqueOrThrow({ where: { email }, include: { firm: true } });
    assert.equal(u.name, "Léa Nord");
    assert.equal(u.role, "architect");
    assert.equal(u.referredById, p.id);
    assert.equal(u.classId, null); // statut de départ de la grille
    assert.equal(u.firm?.vat, number);
    assert.equal(u.firm?.name, "Atelier Nord");
    assert.equal(u.firm?.address, "Rue Haute 1, 1000 Bruxelles");
    assert.equal(await db.invite.count({ where: { userId: u.id } }), 1);
    const req = await db.referralRequest.findFirstOrThrow({ where: { email } });
    assert.equal(req.status, "invited");
    assert.equal(req.auto, true);
    assert.equal(req.userId, u.id);
    // Lien du mot de passe à l'architecte, avis à Mikado Deco.
    assert.equal(sent.length, 2);
    assert.deepEqual(sent[0].to, [email]);
    assert.match(sent[0].text, /\/invitation\//);
    // Constat 86 : classe et taux de départ, et où choisir le prix pro.
    assert.match(sent[0].text, /Statut de départ : \S+, [\d,]+ % de remise/);
    assert.match(sent[0].text, /« Votre prix pro HTVA »/);
    assert.match(sent[0].text, /dans le sélecteur de prix/);
    assert.doesNotMatch(sent[0].text, /s'affichent dès votre première connexion/);
    assert.match(sent[1].subject, /Nouveau compte/);
    assert.match(sent[1].text, new RegExp(`compte-${u.id}`));
    // Constat 61 : le numéro est au registre, pas le mandat. Ni lien client,
    // ni commande, ni contresignature avant la confirmation de Mikado Deco.
    assert.equal(u.identityVerifiedAt, null);
    await assert.rejects(() => createShare(shop, 1, 1, u.id), IdentityPending);
    const colleague = await db.user.create({ data: { email: mail(), name: "Tom", role: "architect", officeId: u.id } });
    assert.equal(await identityVerified(colleague.id), false, "le collègue suit son bureau");
    assert.equal(await confirmIdentity(u.id, "user:admin"), true);
    assert.equal(await identityVerified(colleague.id), true);
    assert.ok(await db.auditLog.findFirst({ where: { kind: "identity.verified", ref: String(u.id) } }));

    // Même TVA une seconde fois : la demande attend, sans appel au registre.
    let called = false;
    setViesLookup(async () => {
      called = true;
      return { status: "valid", name: "", address: "" };
    });
    const twin = await createReferralRequest(
      p,
      { name: "Autre Nord", firm: "Nord bis", email: mail(), vat: number },
      "",
    );
    assert.equal(twin.outcome, "pending");
    assert.equal(called, false);
    const held = (await referralAdmin(shop)).requests.find((x) => x.firm === "Nord bis")!;
    assert.match(held.note, /déjà un bureau/);
  } finally {
    setMailTransport(null);
    setViesLookup(async () => ({ status: "unavailable", reason: "test" }));
  }
});

test("TVA mal formée refusée ; registre muet ou franchise : accès ouvert tout de suite", async () => {
  const sent: Mail[] = [];
  setMailTransport(async (m) => (sent.push(m), { sent: true, id: "x" }));
  try {
    const p = await architect();
    const email = mail();
    await assert.rejects(
      () => createReferralRequest(p, { name: "Max Faux", firm: "Studio F", email, vat: "BE0123456788" }, ""),
      /TVA : BE et 10 chiffres/,
    );
    // Indépendant en franchise : l'accès s'ouvre (Cyril, 13/12/2026), la
    // fiche dira « N° d'entreprise » et le bureau reste à confirmer.
    setViesLookup(async () => ({ status: "invalid" }));
    const r = await createReferralRequest(
      p,
      { name: "Max Franchise", firm: "Studio F", email, vat: vat() },
      "",
    );
    assert.equal(r.outcome, "opened");
    const u = await db.user.findUniqueOrThrow({ where: { email }, include: { firm: true } });
    assert.equal(u.firm?.vatActive, false);
    assert.equal(u.identityVerifiedAt, null);
    assert.equal(u.referredById, p.id);
    const req = await db.referralRequest.findFirstOrThrow({ where: { email } });
    assert.equal(req.status, "invited");
    assert.match(req.note, /sans TVA active/);
    assert.match(sent.find((m) => /Nouveau compte ouvert/.test(m.subject))!.text, /sans TVA active/);
    // Registre muet : ouvert aussi, sans adresse reprise du registre.
    setViesLookup(async () => ({ status: "unavailable", reason: "test" }));
    const quiet = mail();
    assert.equal(
      (await createReferralRequest(null, { name: "Léo Muet", firm: "Studio L", email: quiet, vat: vat() }, "")).outcome,
      "opened",
    );
    const l = await db.user.findUniqueOrThrow({ where: { email: quiet }, include: { firm: true } });
    assert.equal(l.firm?.vatActive, true);
    assert.equal(l.firm?.address, "");
  } finally {
    setMailTransport(null);
    setViesLookup(async () => ({ status: "unavailable", reason: "test" }));
  }
});

test("même numéro qu'un bureau : le compte accepté rejoint ce bureau, sans parrain", async () => {
  setMailTransport(async () => ({ sent: true, id: "x" }));
  try {
    const owner = await architect("Iris Fondatrice");
    const number = vat();
    await db.firmProfile.create({ data: { userId: owner.id, name: "Atelier Iris", vat: number } });
    const p = await architect();
    const email = mail();
    const r = await createReferralRequest(
      p,
      { name: "Hugo Collègue", firm: "Atelier Iris", email, vat: number },
      "",
    );
    assert.equal(r.outcome, "pending");
    const req = await db.referralRequest.findFirstOrThrow({ where: { email } });
    assert.match(req.note, /rejoint ce bureau/);
    await inviteFromRequest(req.id);
    const u = await db.user.findUniqueOrThrow({ where: { email }, include: { firm: true } });
    assert.equal(u.officeId, owner.id);
    assert.equal(u.referredById, null);
    assert.equal(u.firm, null);
  } finally {
    setMailTransport(null);
  }
});

test("inscription directe : accès ouvert sans parrain", async () => {
  const sent: Mail[] = [];
  setMailTransport(async (m) => {
    sent.push(m);
    return { sent: true, id: "x" };
  });
  setViesLookup(async () => ({ status: "valid", name: "", address: "" }));
  try {
    const email = mail();
    const r = await createReferralRequest(
      null,
      { firstName: "Noé", lastName: "Seul", firm: "Studio Seul", email, vat: vat() },
      "",
    );
    assert.equal(r.outcome, "opened");
    const u = await db.user.findUniqueOrThrow({ where: { email } });
    assert.equal(u.referredById, null);
    assert.equal(u.referredAt, null);
    assert.equal((await db.referralRequest.findFirstOrThrow({ where: { email } })).referrerId, null);
    assert.match(sent[1].text, /Inscription directe/);
  } finally {
    setMailTransport(null);
    setViesLookup(async () => ({ status: "unavailable", reason: "test" }));
  }
});

// Audit, constat 88 : deux 503 (lien et alerte) ne donnent plus « opened ».
test("bienvenue en échec : compte créé, envoi échoué signalé, reprise sans doublon", async () => {
  const { requestPasswordReset, RESET } = await import("../../app/services/auth.server");
  setMailTransport(async () => ({ sent: false, reason: "http-503" }));
  setViesLookup(async () => ({ status: "valid", name: "SRL", address: "Rue 1, 1000 Bruxelles" }));
  try {
    const email = mail();
    const form = { firstName: "Mia", lastName: "Sud", firm: "Atelier Sud", email, vat: vat().slice(2) };
    const r = await createReferralRequest(null, form, "");
    assert.equal(r.outcome, "opened-unsent");
    const u = await db.user.findUniqueOrThrow({ where: { email } });
    const log = await db.auditLog.findFirst({ where: { kind: "welcome.failed", ref: String(u.id) } });
    assert.ok(log, "file visible indépendante des e-mails");
    assert.equal(JSON.parse(log!.detail).alert, false);
    // Réinscription avec la même adresse : aucun second compte, réponse neutre.
    assert.equal((await createReferralRequest(null, form, "")).outcome, "known");
    assert.equal(await db.user.count({ where: { email } }), 1);
    // Reprise contrôlée : « Mot de passe oublié » envoie le lien au titulaire.
    const out: Mail[] = [];
    setMailTransport(async (m) => {
      out.push(m);
      return { sent: true, id: "ok" };
    });
    RESET.minResponseMs = 0;
    process.env.SESSION_SECRET ||= "s".repeat(40);
    await requestPasswordReset(
      new Request("https://pro.example/mot-de-passe-oublie", {
        method: "POST",
        headers: { "x-real-ip": "10.0.0.88", origin: "https://pro.example" },
      }),
      email,
    );
    assert.equal(out.length, 1);
    assert.deepEqual(out[0].to, [email]);
  } finally {
    setMailTransport(null);
    setViesLookup(async () => ({ status: "unavailable", reason: "test" }));
  }
});

test("demande d'accès en néerlandais : bienvenue, ouverture et refus dans la langue du formulaire", async () => {
  const sent: Mail[] = [];
  setMailTransport(async (m) => (sent.push(m), { sent: true, id: "x" }));
  try {
    const p = await architect("Parrain NL");
    // Registre muet : l'accès s'ouvre tout de suite, bienvenue en néerlandais.
    const lies = mail();
    assert.equal(
      (await createReferralRequest(p, { name: "Lies Peeters", firm: "Studio L", email: lies, vat: vat() }, "10.0.9.1", "nl")).outcome,
      "opened",
    );
    const welcome = sent.find((m) => m.to.includes(lies))!;
    assert.match(welcome.subject, /^Uw toegang tot .+ is geopend$/);
    assert.match(welcome.text, /^Uw toegang tot .+ is geopend\n\nBeste Lies, kies uw wachtwoord \(link 7 dagen geldig\)\./);
    assert.match(welcome.text, /Mijn wachtwoord kiezen/);
    assert.equal((await db.referralRequest.findFirstOrThrow({ where: { email: lies } })).locale, "nl");
    assert.equal((await db.user.findUniqueOrThrow({ where: { email: lies } })).locale, "nl", "le compte s'ouvre en néerlandais");

    // Demande traitée à la main : la réponse suit la langue gardée.
    const jan = mail();
    const r1 = await db.referralRequest.create({
      data: { name: "Jan Claes", firm: "Studio J", email: jan, vat: vat(), referrerId: p.id, note: "test", locale: "nl" },
    });
    const { user } = await inviteFromRequest(r1.id);
    assert.equal(user.locale, "nl");
    assert.match(sent.at(-1)!.subject, /^Uw toegang tot .+ is geopend · aanvraag nr\. \d+$/);
    const tom = mail();
    const r2 = await db.referralRequest.create({
      data: { name: "Tom Smith", firm: "Studio T", email: tom, vat: vat(), referrerId: p.id, note: "test", locale: "en" },
    });
    await dismissRequest(r2.id);
    assert.match(sent.at(-1)!.subject, /^Access request declined · no\. \d+$/);
    assert.match(sent.at(-1)!.text, /^Mikado Pro is not taking your access request further \(no\. \d+\)\./);
  } finally {
    setMailTransport(null);
  }
});
