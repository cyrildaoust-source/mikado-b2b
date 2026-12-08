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

// Dossiers de favoris (Cyril, 08/12/2026).
test("dossiers : création, rangement avec finition, retrait, suppression", async () => {
  const { createFolder, renameFolder, deleteFolder, setFolderItem, listFolders } = await import(
    "../../app/services/favorites.server"
  );
  const ana = await account("AnaDossier");
  const ben = await account("BenDossier");
  const villa = await createFolder(ana.id, "  Villa   Lune ");
  await assert.rejects(createFolder(ana.id, "villa lune"), /déjà un dossier/);
  await assert.rejects(createFolder(ana.id, "   "), /nom/);
  // Ranger un produit le met aussi dans les favoris, avec la finition vue.
  await setFolderItem(ana.id, villa, "201", "gid://shopify/ProductVariant/9", true);
  await setFolderItem(ana.id, villa, "202", "pas une finition", true);
  assert.deepEqual((await listFavorites(ana.id)).sort(), ["201", "202"]);
  let [f] = await listFolders(ana.id);
  assert.equal(f.name, "Villa Lune");
  assert.deepEqual(
    f.items.map((i) => [i.productId, i.variantId]).sort(),
    [
      ["201", "gid://shopify/ProductVariant/9"],
      ["202", null],
    ],
  );
  // Un autre compte ne touche pas au dossier.
  await assert.rejects(setFolderItem(ben.id, villa, "203", null, true), /n'existe plus/);
  await assert.rejects(renameFolder(ben.id, villa, "Pris"), /n'existe plus/);
  await deleteFolder(ben.id, villa);
  assert.equal((await listFolders(ana.id)).length, 1);
  // Sorti du dossier : reste favori. Retiré des favoris : quitte le dossier.
  await setFolderItem(ana.id, villa, "201", null, false);
  assert.deepEqual((await listFavorites(ana.id)).sort(), ["201", "202"]);
  await setFavorite(ana.id, "202", false);
  [f] = await listFolders(ana.id);
  assert.equal(f.items.length, 0);
  await renameFolder(ana.id, villa, "Maison Uccle");
  assert.equal((await listFolders(ana.id))[0].name, "Maison Uccle");
  await deleteFolder(ana.id, villa);
  assert.equal((await listFolders(ana.id)).length, 0);
  assert.deepEqual(await listFavorites(ana.id), ["201"]);
});
