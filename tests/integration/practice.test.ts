import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import { setMailTransport } from "../../app/services/mail.server";
import {
  createReferralRequest,
  inviteFromRequest,
  referralAdmin,
} from "../../app/services/referral.server";
import { setViesLookupForTests } from "../../app/services/vies.server";
import {
  getPractice,
  practicePending,
  savePractice,
  skipPractice,
} from "../../app/services/practice.server";
import { EMPTY_PRACTICE } from "../../app/domain/practice";

const mail = () => `p-${Date.now()}-${Math.random()}@test.be`;
function vat() {
  const head = String(Math.floor(Math.random() * 9e7) + 1e6).padStart(8, "0");
  return `BE0${head.slice(0, 7)}${String(97 - (Number(`0${head.slice(0, 7)}`) % 97)).padStart(2, "0")}`;
}
setMailTransport(async () => ({ sent: true, id: "x" }));

test("accès ouvert tout seul : profession et site repris, Instagram dans la pratique", async () => {
  setViesLookupForTests(async () => ({ status: "valid", name: "ATELIER B", address: "Rue X 1\n1180 Uccle" }));
  const email = mail();
  const r = await createReferralRequest(
    null,
    {
      firstName: "Inès",
      lastName: "Test",
      firm: "Atelier B",
      email,
      vat: vat(),
      phone: "+32 470 00 00 00",
      profession: "architecte-interieur",
      web: "https://www.instagram.com/atelier.b/",
    },
    "",
  );
  assert.equal(r.outcome, "opened");
  const user = await db.user.findUniqueOrThrow({ where: { email } });
  const { practice } = await getPractice(user.id);
  assert.equal(practice.profession, "architecte-interieur");
  assert.equal(practice.instagram, "@atelier.b");
  assert.equal((await db.firmProfile.findUnique({ where: { userId: user.id } }))?.website, "");
  assert.equal(await practicePending(user), true);
});

test("demande vérifiée à la main : la profession suit, l'équipe la voit", async () => {
  const owner = await db.user.create({ data: { email: mail(), name: "Owner", role: "architect" } });
  const number = vat();
  await db.firmProfile.create({ data: { userId: owner.id, name: "Studio H", vat: number } });
  const email = mail();
  await createReferralRequest(
    null,
    {
      name: "Hugo Test",
      firm: "Studio H",
      email,
      vat: number,
      phone: "0470000000",
      profession: "autre",
      professionOther: "Scénographe",
      web: "www.studio-h.be",
    },
    "",
  );
  const req = (await referralAdmin("x.local")).requests.find((x) => x.email === email)!;
  assert.equal(req.profession, "autre");
  assert.equal(req.professionOther, "Scénographe");
  assert.equal(req.web, "www.studio-h.be");
  const { user } = await inviteFromRequest(req.id);
  assert.equal((await getPractice(user.id)).practice.professionOther, "Scénographe");
  assert.equal(user.officeId, owner.id);
});

test("questionnaire : rempli ou remis à plus tard, il ne s'ouvre plus de lui-même", async () => {
  const a = await db.user.create({ data: { email: mail(), name: "A", role: "architect" } });
  const b = await db.user.create({ data: { email: mail(), name: "B", role: "architect" } });
  const team = await db.user.create({ data: { email: mail(), name: "Équipe", role: "admin" } });
  assert.equal(await practicePending(a), true);
  assert.equal(await practicePending(team), false);
  await savePractice(a.id, { ...EMPTY_PRACTICE, profession: "decorateur", styles: ["japandi"] });
  assert.equal(await practicePending(a), false);
  assert.deepEqual((await getPractice(a.id)).practice.styles, ["japandi"]);
  await skipPractice(b.id);
  assert.equal(await practicePending(b), false);
  await db.user.delete({ where: { id: a.id } });
  assert.equal(await db.practiceProfile.count({ where: { userId: a.id } }), 0);
});

test("Ma pratique : reprise après une étape et édition isolée des préférences", async () => {
  const user = await db.user.create({ data: { email: mail(), name: "Chloé", role: "architect" } });
  await savePractice(user.id, { profession: "architecte" }, false);
  assert.equal(await practicePending(user), true);
  await savePractice(user.id, { teamSize: "2-5" }, false);
  await savePractice(user.id, { styles: ["japandi"] });
  await savePractice(user.id, { styles: [] });
  assert.equal(await practicePending(user), false);
  assert.deepEqual((await getPractice(user.id)).practice, { ...EMPTY_PRACTICE, profession: "architecte", teamSize: "2-5" });
});
