import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import { getFirm, lockedFields, saveFirm } from "../../app/services/firm.server";

// Nom du cabinet et TVA figés pour l'architecte une fois remplis (Cyril, 03/12/2026).
const blank = { name: "", address: "", vat: "", phone: "", email: "", website: "" };

test("identité figée pour l'architecte, coordonnées libres, Mikado Deco corrige", async () => {
  const u = await db.user.create({
    data: { email: `firm-${Date.now()}@test.be`, name: "Ana Firm", role: "architect" },
  });
  // Première saisie : tout passe.
  await saveFirm(u.id, { ...blank, name: "Atelier Ana", vat: "BE 0123.456.789", phone: "1" }, { lockIdentity: true });
  let f = await getFirm(u.id);
  assert.equal(f.name, "Atelier Ana");
  assert.equal(f.vat, "BE0123456789");
  assert.deepEqual(lockedFields(f), ["name", "vat"]);

  // L'architecte tente de changer nom et TVA : refusé ; adresse et téléphone changent.
  await saveFirm(
    u.id,
    { ...blank, name: "Autre", vat: "BE9", address: "Rue 2", phone: "2" },
    { lockIdentity: true },
  );
  f = await getFirm(u.id);
  assert.equal(f.name, "Atelier Ana");
  assert.equal(f.vat, "BE0123456789");
  assert.equal(f.address, "Rue 2");
  assert.equal(f.phone, "2");

  // Mikado Deco corrige depuis « Accès ».
  await saveFirm(u.id, { ...blank, name: "Atelier Ana SRL", vat: "BE0123456789", address: "Rue 2" });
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
