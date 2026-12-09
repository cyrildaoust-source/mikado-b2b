import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import {
  changePassword,
  completePasswordReset,
  currentUser,
  hashPassword,
  logoutEverywhere,
  startSession,
} from "../../app/services/auth.server";

// Audit, constat 45 : deux sessions ouvertes, mot de passe changé, l'ancienne
// session ne vaut plus ; « Déconnecter tous les appareils » ferme tout.
process.env.SESSION_SECRET ||= "s".repeat(40);

const cookieOf = async (res: Response) => res.headers.get("Set-Cookie")!.split(";")[0];
const asReq = (cookie: string) => new Request("https://pro.example/app", { headers: { cookie } });

async function account(email: string) {
  return db.user.create({
    data: { email, name: "Sessions", role: "architect", passwordHash: await hashPassword("ancien-mot-de-passe") },
  });
}

test("changement de mot de passe : l'autre session tombe, la nouvelle vaut", async () => {
  const u = await account(`s1-${Date.now()}@test.be`);
  const tablette = await cookieOf(await startSession(new Request("https://pro.example/connexion"), u.id, "/app"));
  const bureau = await cookieOf(await startSession(new Request("https://pro.example/connexion"), u.id, "/app"));
  assert.equal((await currentUser(asReq(tablette)))?.id, u.id);

  const token = "jeton-test-" + Date.now();
  const { createHash } = await import("node:crypto");
  await db.passwordReset.create({
    data: { userId: u.id, tokenHash: createHash("sha256").update(token).digest("hex"), expiresAt: new Date(Date.now() + 3600_000) },
  });
  await completePasswordReset(token, "nouveau-mot-de-passe-solide");
  assert.equal(await currentUser(asReq(tablette)), null, "ancienne session refusée");
  assert.equal(await currentUser(asReq(bureau)), null);
  const fresh = await cookieOf(await startSession(new Request("https://pro.example/connexion"), u.id, "/app"));
  assert.equal((await currentUser(asReq(fresh)))?.id, u.id);
});

test("déconnecter tous les appareils : toutes les sessions tombent", async () => {
  const u = await account(`s2-${Date.now()}@test.be`);
  const a = await cookieOf(await startSession(new Request("https://pro.example/connexion"), u.id, "/app"));
  const b = await cookieOf(await startSession(new Request("https://pro.example/connexion"), u.id, "/app"));
  await logoutEverywhere(asReq(a), u.id);
  assert.equal(await currentUser(asReq(a)), null);
  assert.equal(await currentUser(asReq(b)), null);
  assert.equal(await db.auditLog.count({ where: { kind: "session.logout-all", ref: String(u.id) } }), 1);
});

// Mon compte (Cyril, 09/12/2026) : changer son mot de passe une fois connecté.
test("changement de mot de passe connecté : l'autre appareil tombe, celui-ci reste", async () => {
  const u = await account(`s3-${Date.now()}@test.be`);
  const tablette = await cookieOf(await startSession(new Request("https://pro.example/connexion"), u.id, "/app"));
  const ici = await cookieOf(await startSession(new Request("https://pro.example/connexion"), u.id, "/app"));
  const post = () => new Request("https://pro.example/app/compte", { method: "POST", headers: { cookie: ici } });

  await assert.rejects(changePassword(post(), u.id, "pas-le-bon-mot", "nouveau-mot-de-passe-solide"), /actuel/);
  await assert.rejects(changePassword(post(), u.id, "ancien-mot-de-passe", "court"), /10 caractères/);
  await assert.rejects(changePassword(post(), u.id, "ancien-mot-de-passe", "ancien-mot-de-passe"), /même/);
  assert.equal((await currentUser(asReq(tablette)))?.id, u.id, "rien n'a changé après un refus");

  const res = await changePassword(post(), u.id, "ancien-mot-de-passe", "nouveau-mot-de-passe-solide");
  assert.equal(res.headers.get("Location"), "/app/compte?mot-de-passe=change");
  assert.equal(await currentUser(asReq(tablette)), null, "l'autre appareil est déconnecté");
  assert.equal((await currentUser(asReq(await cookieOf(res))))?.id, u.id, "cet appareil reste connecté");
  assert.equal(await db.auditLog.count({ where: { kind: "password.change", ref: String(u.id) } }), 1);
});

test("changement de mot de passe connecté : cinq erreurs bloquent un quart d'heure", async () => {
  const u = await account(`s5-${Date.now()}@test.be`);
  const req = () => new Request("https://pro.example/app/compte", { method: "POST" });
  for (let i = 0; i < 5; i++)
    await assert.rejects(changePassword(req(), u.id, `faux-${i}`, "nouveau-mot-de-passe-solide"), /actuel/);
  await assert.rejects(changePassword(req(), u.id, "ancien-mot-de-passe", "nouveau-mot-de-passe-solide"), /Trop d'essais/);
});

// Audit, constat 22 : un compte connecté qui ouvre le lien (aperçu interne)
// n'ajoute pas d'ouverture ; le même navigateur sans session compte.
test("lien client ouvert par un compte connecté : pas compté", async () => {
  const { countsAsOpening } = await import("../../app/services/share-views.server");
  const u = await account(`s4-${Date.now()}@test.be`);
  const cookie = await cookieOf(await startSession(new Request("https://pro.example/connexion"), u.id, "/app"));
  const ua = "Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15";
  const open = (headers: Record<string, string>) => countsAsOpening(new Request("https://pro.example/d/abc", { headers }));
  assert.equal(await open({ "user-agent": ua, cookie }), false);
  assert.equal(await open({ "user-agent": ua }), true);
});
