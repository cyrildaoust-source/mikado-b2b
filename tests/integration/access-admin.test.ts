import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import {
  createAccess,
  findAccess,
  setUserClass,
  switchKind,
  toggleAccess,
} from "../../app/services/access-admin.server";

const stamp = Date.now();

test("accès : création, doublon, statut inconnu", async () => {
  const made = await createAccess("test", { name: "Archi Accès", email: ` Acces-${stamp}@Test.be `, kind: "architect" });
  assert.ok("ok" in made && made.token);
  const again = await createAccess("test", { name: "Autre", email: `acces-${stamp}@test.be`, kind: "house" });
  assert.deepEqual(again, { error: "Cet e-mail a déjà un accès." });
  const u = await db.user.findUniqueOrThrow({ where: { email: `acces-${stamp}@test.be` } });
  assert.equal(u.role, "architect");
  assert.ok(u.identityVerifiedAt);
  assert.deepEqual(await setUserClass("test", u.id, 999_999_999), { error: "Statut ou accès introuvable." });
});

test("type d'accès : un membre d'un bureau ne devient pas compte boutique", async () => {
  const owner = await db.user.create({ data: { email: `owner-${stamp}@test.be`, name: "Titulaire", role: "architect" } });
  await db.user.create({ data: { email: `mate-${stamp}@test.be`, name: "Collègue", role: "architect", officeId: owner.id } });
  const r = await switchKind("test", (await findAccess(owner.id))!);
  assert.ok("error" in r && /bureau avec des collègues/.test(r.error));
  const solo = await db.user.create({ data: { email: `solo-${stamp}@test.be`, name: "Solo", role: "architect" } });
  assert.ok("ok" in (await switchKind("test", (await findAccess(solo.id))!)));
  assert.equal((await findAccess(solo.id))!.house, true);
});

test("retrait d'un accès : sessions fermées, pas le sien", async () => {
  const u = await db.user.create({ data: { email: `toggle-${stamp}@test.be`, name: "Retiré", role: "architect" } });
  assert.deepEqual(await toggleAccess("test", u.id, u), { error: "Vous ne pouvez pas retirer votre propre accès." });
  assert.ok("ok" in (await toggleAccess("test", undefined, u)));
  const after = (await findAccess(u.id))!;
  assert.equal(after.active, false);
  assert.equal(after.sessionVersion, u.sessionVersion + 1);
  await toggleAccess("test", undefined, after);
  assert.equal((await findAccess(u.id))!.active, true);
});
