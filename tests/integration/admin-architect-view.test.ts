import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import {
  architectEmailOf,
  currentUser,
  hashPassword,
  login,
  switchToAdmin,
  switchToArchitect,
} from "../../app/services/auth.server";

// Compte architecte de Mikado Deco (Cyril, 12/12/2026) : un accès architecte
// ordinaire, ouvert depuis l'administration, avec retour à l'administration.
process.env.SESSION_SECRET ||= "s".repeat(40);
process.env.ADMIN_EMAIL = "chef@vue.test";

const req = (cookie = "") =>
  new Request("https://pro.example/app/changer-de-vue", {
    method: "POST",
    headers: { "x-real-ip": "10.9.0.1", origin: "https://pro.example", cookie },
  });
const cookieOf = (r: Response) => r.headers.get("set-cookie")!.split(";")[0];

test("adresse du compte architecte", () => {
  assert.equal(architectEmailOf("Chef@Vue.test"), "chef+architecte@vue.test");
  assert.equal(architectEmailOf("chef+x@vue.test"), "chef+architecte@vue.test");
});

test("l'administration ouvre un compte architecte ordinaire et y revient", async () => {
  const admin = await db.user.create({
    data: { email: "chef@vue.test", name: "Mikado Deco", role: "admin", passwordHash: await hashPassword("mot-de-passe-long") },
  });
  const adminCookie = cookieOf((await login(req(), "chef@vue.test", "mot-de-passe-long", "/app"))!);

  const toArch = await switchToArchitect(req(adminCookie), admin.id);
  const archCookie = cookieOf(toArch);
  const seen = await currentUser(req(archCookie));
  assert.equal(seen?.role, "architect");
  assert.equal(seen?.email, "chef+architecte@vue.test");
  assert.equal(seen?.fromAdmin, true);
  assert.equal(seen?.team, undefined);
  const row = await db.user.findUniqueOrThrow({ where: { email: "chef+architecte@vue.test" } });
  assert.equal(row.role, "architect");
  assert.equal(row.house, false);

  // Une seconde fois : le même compte, pas un nouveau.
  await switchToArchitect(req(adminCookie), admin.id);
  assert.equal(await db.user.count({ where: { email: "chef+architecte@vue.test" } }), 1);

  const back = await currentUser(req(cookieOf(await switchToAdmin(req(archCookie)))));
  assert.equal(back?.role, "admin");
  assert.equal(back?.id, admin.id);
  assert.equal(back?.fromAdmin, undefined);

  // Administrateur déconnecté partout : la session architecte tombe aussi.
  await db.user.update({ where: { id: admin.id }, data: { sessionVersion: { increment: 1 } } });
  assert.equal(await currentUser(req(archCookie)), null);
});

test("un architecte ne passe pas en administration", async () => {
  const a = await db.user.create({
    data: { email: "archi@vue.test", name: "Archi", role: "architect", passwordHash: await hashPassword("mot-de-passe-long") },
  });
  const cookie = cookieOf((await login(req(), "archi@vue.test", "mot-de-passe-long", "/app"))!);
  await assert.rejects(() => switchToArchitect(req(cookie), a.id));
  await assert.rejects(() => switchToAdmin(req(cookie)));
});
