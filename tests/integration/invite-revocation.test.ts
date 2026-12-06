import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import {
  acceptInvite,
  createInvite,
  findInvite,
  login,
  verifyPassword,
} from "../../app/services/auth.server";

// Audit Mikado Pro, constat 62 : un ancien lien d'activation ne remplace
// jamais le mot de passe ; chaque lien ne sert qu'une fois.
process.env.SESSION_SECRET ||= "s".repeat(40);
const mail = () => `inv-${Date.now()}-${Math.random()}@test.be`;
const hashOf = async (id: number) =>
  (await db.user.findUniqueOrThrow({ where: { id } })).passwordHash!;

test("A puis B : activer B, A ne fonctionne plus", async () => {
  const u = await db.user.create({ data: { email: mail(), name: "Inès", role: "architect" } });
  const a = await createInvite(u.id);
  const b = await createInvite(u.id);
  assert.equal(await findInvite(a), null, "A révoqué dès l'émission de B");
  await acceptInvite(b, "mot-de-passe-de-b-123");
  const after = await hashOf(u.id);
  await assert.rejects(() => acceptInvite(a, "pirate-pirate-123"), /plus valable/);
  assert.equal(await hashOf(u.id), after, "le mot de passe de B reste");
  assert.ok(await verifyPassword("mot-de-passe-de-b-123", after));
});

test("deux consommations simultanées de B : une seule activation", async () => {
  const u = await db.user.create({ data: { email: mail(), name: "Jules", role: "architect" } });
  const b = await createInvite(u.id);
  const r = await Promise.allSettled([
    acceptInvite(b, "premier-premier-123"),
    acceptInvite(b, "second-second-123"),
  ]);
  assert.equal(r.filter((x) => x.status === "fulfilled").length, 1);
  assert.equal(await db.invite.count({ where: { userId: u.id, usedAt: null } }), 0);
});

test("compte déjà activé : une ancienne activation encore ouverte est refusée", async () => {
  const u = await db.user.create({ data: { email: mail(), name: "Karim", role: "architect" } });
  const a = await createInvite(u.id);
  // Mot de passe posé par une autre voie (récupération) pendant que A reste ouvert.
  await db.user.update({ where: { id: u.id }, data: { passwordHash: "x" } });
  assert.equal(await findInvite(a), null);
  await assert.rejects(() => acceptInvite(a, "pirate-pirate-123"), /plus valable/);
  assert.equal(await hashOf(u.id), "x");
});

test("lien de secours émis volontairement : remplace le mot de passe, une fois", async () => {
  const u = await db.user.create({ data: { email: mail(), name: "Léon", role: "architect", passwordHash: "x" } });
  const r = await createInvite(u.id, "recovery");
  await acceptInvite(r, "nouveau-nouveau-123");
  assert.ok(await verifyPassword("nouveau-nouveau-123", await hashOf(u.id)));
  await assert.rejects(() => acceptInvite(r, "encore-encore-123"), /plus valable/);
  void login;
});
