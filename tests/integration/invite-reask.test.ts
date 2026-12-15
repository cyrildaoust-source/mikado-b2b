import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import { setMailTransport, type Mail } from "../../app/services/mail.server";
import { requestNewInvite } from "../../app/services/auth.server";

// Constat 05 : invitation expirée, demande neutre ; le bureau est prévenu,
// aucun lien ne part vers l'adresse saisie.
const sent: Mail[] = [];
setMailTransport(async (m) => {
  sent.push(m);
  return { sent: true, id: "x" };
});
const mail = (p: string) => `${p}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@test.be`;
const req = (ip: string) => new Request("http://local/invitation/x", { method: "POST", headers: { "x-forwarded-for": ip } });

test("nouvelle invitation : le responsable du bureau est prévenu, réponse identique sinon", async () => {
  const owner = await db.user.create({ data: { email: mail("chef"), name: "Ana Chef", role: "architect", passwordHash: "x" } });
  const colleague = await db.user.create({ data: { email: mail("coll"), name: "Bob Collègue", role: "architect", officeId: owner.id } });
  const active = await db.user.create({ data: { email: mail("actif"), name: "Carla Active", role: "architect", passwordHash: "x" } });

  await requestNewInvite(req("10.0.0.1"), colleague.email.toUpperCase());
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].to, [owner.email]);
  assert.match(sent[0].text, /^Bob Collègue demande une nouvelle invitation/);
  assert.ok(sent[0].text.includes(`${colleague.email} n'a pas pu ouvrir son accès`));
  assert.ok(!sent[0].text.includes("/invitation/"));

  // Compte déjà actif ou adresse inconnue : rien ne part, même délai.
  const t0 = Date.now();
  await requestNewInvite(req("10.0.0.2"), active.email);
  await requestNewInvite(req("10.0.0.3"), "personne@inconnu.be");
  assert.ok(Date.now() - t0 >= 2900);
  assert.equal(sent.length, 1);
});
