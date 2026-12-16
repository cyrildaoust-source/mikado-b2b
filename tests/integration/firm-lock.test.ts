import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import { FirmIssueError, getFirm, lockedFields, saveFirm } from "../../app/services/firm.server";

const blank = { name: "", legacyAddress: "", vat: "", phone: "", email: "", website: "" };

test("bureau : refuser une nouvelle paire incohérente sans bloquer une ancienne fiche", async () => {
  const u = await db.user.create({
    data: { email: `firm-cp-${Date.now()}@test.be`, name: "Anne", role: "architect" },
  });
  const address = { ...blank, street: "Rue du test 2", postalCode: "1050", city: "Uccle" };
  const save = (patch: Partial<typeof address> & { country?: string }) =>
    saveFirm(u.id, { ...address, ...patch }, { lockIdentity: true });
  await assert.rejects(save({}), (e) => e instanceof FirmIssueError && e.field === "city");
  await db.firmProfile.create({ data: { userId: u.id, address: "Rue du test 2\n1050 Uccle" } });
  await save({ phone: "2" });
  assert.equal((await getFirm(u.id)).phone, "2");
  await save({ city: "Ixelles" });
  await assert.rejects(save({}), FirmIssueError);
  assert.equal((await getFirm(u.id)).city, "Ixelles");
  await save({ country: "FR", postalCode: "75001", city: "Paris" });
  assert.equal((await getFirm(u.id)).city, "Paris");
});

test("identité figée pour l'architecte, coordonnées libres, Mikado Deco corrige", async () => {
  const u = await db.user.create({
    data: { email: `firm-${Date.now()}@test.be`, name: "Ana Firm", role: "architect" },
  });
  await saveFirm(u.id, { ...blank, name: "Atelier Ana", vat: "BE 0123.456.789", phone: "1" }, { lockIdentity: true });
  let f = await getFirm(u.id);
  assert.equal(f.name, "Atelier Ana");
  assert.equal(f.vat, "BE0123456789");
  assert.deepEqual(lockedFields(f), ["name", "vat"]);

  await saveFirm(
    u.id,
    { ...blank, name: "Autre", vat: "BE9", legacyAddress: "Rue 2", phone: "2" },
    { lockIdentity: true },
  );
  f = await getFirm(u.id);
  assert.equal(f.name, "Atelier Ana");
  assert.equal(f.vat, "BE0123456789");
  assert.equal(f.address, "Rue 2");
  assert.equal(f.phone, "2");

  await saveFirm(u.id, { ...blank, name: "Atelier Ana SRL", vat: "BE0123456789", legacyAddress: "Rue 2" });
  assert.equal((await getFirm(u.id)).name, "Atelier Ana SRL");
});

test("un champ d'identité encore vide reste à compléter", async () => {
  const u = await db.user.create({
    data: { email: `firm2-${Date.now()}@test.be`, name: "Bob Firm", role: "architect" },
  });
  await saveFirm(u.id, { ...blank, name: "Studio Bob" }, { lockIdentity: true });
  assert.deepEqual(lockedFields(await getFirm(u.id)), ["name"]);
  await saveFirm(u.id, { ...blank, name: "X", vat: "BE0999999999" }, { lockIdentity: true });
  const f = await getFirm(u.id);
  assert.equal(f.name, "Studio Bob");
  assert.equal(f.vat, "BE0999999999");
});
