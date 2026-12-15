import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import { setMailTransport, type Mail } from "../../app/services/mail.server";
import { getFirm, saveFirm } from "../../app/services/firm.server";
import { documentSeller } from "../../app/services/seller.server";
import { setReferrer } from "../../app/services/referral.server";
import {
  inviteColleague,
  officeMemberIds,
  officeTeam,
  OfficeRefused,
  reinviteColleague,
  removeColleague,
} from "../../app/services/office.server";

const mail = () => `o-${Date.now()}-${Math.random()}@test.be`;
const blank = { name: "", legalForm: "PP", address: "", vat: "", phone: "", email: "", website: "" };

async function founder() {
  const u = await db.user.create({
    data: { email: mail(), name: "Rita Fondatrice", role: "architect" },
  });
  await saveFirm(u.id, { ...blank, name: "Atelier Rita", address: "Rue 1", vat: "BE0123456789", iban: "BE68539007547034" });
  return u;
}

test("bureau : la fondatrice invite, le collègue partage la fiche et signe au nom du bureau", async () => {
  const sent: Mail[] = [];
  setMailTransport(async (m) => {
    sent.push(m);
    return { sent: true, id: "x" };
  });
  try {
    const owner = await founder();
    const email = mail();
    const r = await inviteColleague(owner.id, { firstName: "Paul", lastName: "Collègue", email });
    assert.equal(r.mailed, true);
    // Constat 63 : le lien part au collègue, jamais à l'invitant.
    assert.equal("link" in r, false);
    assert.match(sent[0].text, /\/invitation\//);
    const c = await db.user.findUniqueOrThrow({ where: { email } });
    assert.equal(c.officeId, owner.id);
    assert.equal(c.name, "Paul Collègue");
    assert.equal(c.role, "architect");
    assert.deepEqual(sent[0].to, [email]);
    assert.match(sent[0].text, /Atelier Rita/);
    assert.match(sent[1].subject, /Collègue invité · compte n° \d+/);
    assert.match(sent[1].text, /Paul Collègue/);

    // Même fiche, même émetteur sur le PDF, même liste de membres.
    assert.equal((await getFirm(c.id)).name, "Atelier Rita");
    assert.equal((await documentSeller(c.id)).name, "Atelier Rita");
    assert.deepEqual(await officeMemberIds(c.id), [owner.id, c.id]);
    const team = await officeTeam(c.id);
    assert.equal(team.isOwner, false);
    assert.equal(team.members.find((m) => m.me)?.ready, false);

    // Le collègue n'invite pas ; même adresse deux fois refusée.
    await assert.rejects(
      () => inviteColleague(c.id, { firstName: "A", lastName: "B", email: mail() }),
      OfficeRefused,
    );
    await assert.rejects(
      () => inviteColleague(owner.id, { firstName: "Paul", lastName: "Bis", email }),
      /déjà un accès/,
    );

    // Nouveau lien tant que le mot de passe manque, puis retrait.
    const first = sent[0].text.match(/\/invitation\/(\S+)/)![1];
    const again = await reinviteColleague(owner.id, c.id);
    assert.deepEqual(again, { mailed: true });
    const resent = sent.at(-1)!;
    assert.deepEqual(resent.to, [email]);
    const second = resent.text.match(/\/invitation\/(\S+)/)![1];
    assert.notEqual(second, first);
    await removeColleague(owner.id, c.id);
    assert.equal((await db.user.findUniqueOrThrow({ where: { id: c.id } })).active, false);
    await assert.rejects(() => removeColleague(owner.id, c.id), OfficeRefused);
  } finally {
    setMailTransport(null);
  }
});

test("bureau : pas d'invitation sans nom ni numéro d'entreprise", async () => {
  const u = await db.user.create({ data: { email: mail(), name: "Sans Fiche", role: "architect" } });
  await assert.rejects(
    () => inviteColleague(u.id, { firstName: "A", lastName: "B", email: mail() }),
    /numéro d'entreprise/,
  );
});

test("numéro sans TVA active : le PDF du bureau dit « N° d'entreprise »", async () => {
  const owner = await founder();
  await saveFirm(owner.id, { ...blank, name: "Atelier Rita", address: "Rue 1", vat: "BE0123456789", iban: "BE68539007547034" }, { vatActive: false });
  const s = await documentSeller(owner.id);
  assert.equal(s.vatActive, false);
});

test("bureau : pas de parrainage entre deux collègues", async () => {
  setMailTransport(async () => ({ sent: true, id: "x" }));
  try {
    const owner = await founder();
    const email = mail();
    await inviteColleague(owner.id, { firstName: "Zoé", lastName: "Collègue", email });
    const c = await db.user.findUniqueOrThrow({ where: { email } });
    await assert.rejects(() => setReferrer(c.id, owner.id), /même bureau/);
  } finally {
    setMailTransport(null);
  }
});

test("bureau néerlandophone : l'invitation et le compte du collègue en néerlandais", async () => {
  const sent: Mail[] = [];
  setMailTransport(async (m) => (sent.push(m), { sent: true, id: "x" }));
  try {
    const owner = await founder();
    await db.user.update({ where: { id: owner.id }, data: { locale: "nl" } });
    const email = mail();
    await inviteColleague(owner.id, { firstName: "Joris", lastName: "Claes", email });
    const invite = sent.find((m) => m.to.includes(email))!;
    assert.equal(invite.subject, "Rita Fondatrice nodigt u uit op Mikado Pro");
    assert.match(invite.text, /^Rita Fondatrice nodigt u uit op Mikado Pro\n\nBeste Joris, u sluit aan bij het bureau Atelier Rita\./);
    assert.match(invite.text, /Mijn wachtwoord kiezen/);
    assert.equal((await db.user.findUniqueOrThrow({ where: { email } })).locale, "nl");
  } finally {
    setMailTransport(null);
  }
});
