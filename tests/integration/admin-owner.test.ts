import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import {
  adminAllowed,
  createInvite,
  currentUser,
  findInvite,
  hashPassword,
  login,
  retireOtherAdmins,
} from "../../app/services/auth.server";

process.env.SESSION_SECRET ||= "s".repeat(40);
process.env.ADMIN_EMAIL = "Patron@Mikado.test";

const req = (ip: string, cookie = "") =>
  new Request("https://pro.example/connexion", {
    method: "POST",
    headers: { "x-real-ip": ip, origin: "https://pro.example", cookie },
  });
const cookieOf = (r: Response | null) => r?.headers.get("set-cookie")?.split(";")[0] ?? "";

async function account(email: string, role: string) {
  return db.user.create({
    data: { email, name: email, role, passwordHash: await hashPassword("mot-de-passe-long") },
  });
}

test("seule l'adresse configurée est administratrice", () => {
  assert.equal(adminAllowed("patron@mikado.test"), true);
  assert.equal(adminAllowed("  PATRON@mikado.test "), true);
  assert.equal(adminAllowed("adjoint@mikado.test"), false);
  const saved = { a: process.env.ADMIN_EMAIL, n: process.env.NODE_ENV };
  try {
    delete process.env.ADMIN_EMAIL;
    delete process.env.BOOTSTRAP_ADMIN_EMAIL;
    process.env.NODE_ENV = "production";
    assert.equal(adminAllowed("patron@mikado.test"), false);
    process.env.BOOTSTRAP_ADMIN_EMAIL = "patron@mikado.test";
    assert.equal(adminAllowed("patron@mikado.test"), true);
  } finally {
    process.env.ADMIN_EMAIL = saved.a;
    process.env.NODE_ENV = saved.n;
    delete process.env.BOOTSTRAP_ADMIN_EMAIL;
  }
});

test("un autre compte administrateur ne se connecte pas et ne reçoit pas de lien", async () => {
  const owner = await account("patron@mikado.test", "admin");
  const other = await account("adjoint@mikado.test", "admin");
  const architect = await account("archi@mikado.test", "architect");

  assert.equal(await login(req("10.1.0.1"), "adjoint@mikado.test", "mot-de-passe-long", "/app"), null);
  assert.equal(await findInvite(await createInvite(other.id)), null);

  const ownerLogin = await login(req("10.1.0.2"), "patron@mikado.test", "mot-de-passe-long", "/app");
  assert.equal(ownerLogin?.status, 302);
  const ownerCookie = cookieOf(ownerLogin);
  assert.equal((await currentUser(req("10.1.0.2", ownerCookie)))?.role, "admin");

  assert.equal((await db.user.findUniqueOrThrow({ where: { id: other.id } })).active, false);
  assert.equal((await db.user.findUniqueOrThrow({ where: { id: owner.id } })).active, true);
  assert.equal((await db.user.findUniqueOrThrow({ where: { id: architect.id } })).active, true);

  await db.user.update({ where: { id: other.id }, data: { active: true } });
  assert.equal(await login(req("10.1.0.3"), "adjoint@mikado.test", "mot-de-passe-long", "/app"), null);
  assert.equal(await retireOtherAdmins(), 1);

  const archLogin = await login(req("10.1.0.4"), "archi@mikado.test", "mot-de-passe-long", "/app");
  assert.equal((await currentUser(req("10.1.0.4", cookieOf(archLogin))))?.role, "architect");
});
