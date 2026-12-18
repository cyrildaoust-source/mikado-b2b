import assert from "node:assert/strict";
import { ouvrir } from "./ouvrir.mjs";

export default async function inspirations(browser, base) {
  const page = await ouvrir(browser, base, "/app/inspirations", { width: 375, height: 812 });
  const image = page.locator(".scene-open").first();
  const dialog = page.locator(".scene-dialog");
  const source = dialog.getByRole("link", { name: "Voir le produit" });
  const save = async (label) => {
    await dialog.getByRole("button", { name: label, exact: true }).click();
    await dialog.waitFor({ state: "detached" });
  };

  try {
    await image.click();
    assert.match(await source.getAttribute("href"), /\?devis=aucun$/);
    const cadre = await dialog.boundingBox();
    await dialog.getByRole("combobox", { name: "Liste" }).click();
    await page.getByRole("option", { name: "Créer une liste" }).click();
    await dialog.getByLabel("Nom de la liste").fill("Bois clair");
    assert.deepEqual(await dialog.boundingBox(), cadre, "Le champ de la nouvelle liste déplace la fenêtre");
    await save("Enregistrer");
    await page.getByRole("link", { name: "Mes listes" }).click();
    await page.getByRole("link", { name: "Bois clair" }).click();
    await image.waitFor();
    await page.reload({ waitUntil: "networkidle" });
    assert.equal(await page.locator(".scene-open").count(), 1);
    await image.click();
    await dialog.getByRole("button", { name: "Projet", exact: true }).click();
    await dialog.getByRole("combobox", { name: "Projet" }).click();
    await page.locator('[role="option"][data-value="p:2"]').click();
    assert.match(await source.getAttribute("href"), /\?devis=2$/);
    await save("Copier ici");
    assert.equal(await page.locator(".scene-open").count(), 1);
    await page.goto(base + "/app/inspirations?projet=2", { waitUntil: "networkidle" });
    await image.waitFor();
    const product = await image.locator("img").getAttribute("src");
    await image.click();
    await dialog.getByRole("button", { name: "Retirer de la sélection" }).click();
    await save("Retirer");
    assert.equal(await page.locator(".scene-open").count(), 0);
    await page.getByRole("link", { name: "Mes listes" }).click();
    await image.waitFor();
    assert.equal(await image.locator("img").getAttribute("src"), product);
  } finally {
    await page.close();
  }
}
