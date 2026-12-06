import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import {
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
