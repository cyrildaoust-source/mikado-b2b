import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import { listFavorites, setFavorite } from "../../app/services/favorites.server";
import { FAVORITES_MAX } from "../../app/domain/favorites";

const account = (name: string) =>
  db.user.create({
    data: { email: `${name}-${Date.now()}-${Math.random()}@test.be`, name, role: "architect" },
  });

// Favoris (Cyril, 07/12/2026) : propres à chaque compte, rejouables, effacés avec le compte.
test("favoris : ajout, doublon sans effet, retrait, liste par compte", async () => {
  const ana = await account("Ana");
  const ben = await account("Ben");
  await setFavorite(ana.id, "101", true);
  await setFavorite(ana.id, "102", true);
  await setFavorite(ana.id, "101", true);
  await setFavorite(ben.id, "103", true);
  assert.deepEqual((await listFavorites(ana.id)).sort(), ["101", "102"]);
  assert.deepEqual(await listFavorites(ben.id), ["103"]);
  await setFavorite(ana.id, "101", false);
  await setFavorite(ana.id, "101", false);
  assert.deepEqual(await listFavorites(ana.id), ["102"]);
  await assert.rejects(setFavorite(ana.id, "gid://shopify/Product/1", true));
  await db.user.delete({ where: { id: ana.id } });
  assert.equal(await db.favorite.count({ where: { userId: ana.id } }), 0);
  assert.deepEqual(await listFavorites(ben.id), ["103"]);
});

test("favoris : plafond par compte", async () => {
  const u = await account("Plein");
  await db.favorite.createMany({
    data: Array.from({ length: FAVORITES_MAX }, (_, i) => ({ userId: u.id, productId: String(1000 + i) })),
  });
  await assert.rejects(setFavorite(u.id, "99", true), /Retirez-en un/);
  // Un favori déjà gardé se rejoue sans erreur, et le retrait libère une place.
  await setFavorite(u.id, "1000", true);
  await setFavorite(u.id, "1000", false);
  await setFavorite(u.id, "99", true);
  assert.equal((await listFavorites(u.id))[0], "99");
});
