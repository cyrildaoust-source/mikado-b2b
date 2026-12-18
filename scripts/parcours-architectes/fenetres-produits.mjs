import assert from "node:assert/strict";
import { ouvrir } from "./ouvrir.mjs";

const cadre = (dialog) => Promise.all([
  dialog.boundingBox(),
  dialog.locator("[data-slot=dialog-header]").boundingBox(),
  dialog.locator("[data-slot=dialog-close]").boundingBox(),
]);

export default async function fenetresProduits(browser, base) {
  for (const width of [1440, 390]) {
    const page = await ouvrir(browser, base, "/app/catalogue", { width, height: 844 });
    try {
      for (const [bouton, titre] of [[".save-product", "Favoris"], [".compare-product", "Comparer"]]) {
        await page.locator(bouton).first().click();
        await page.locator(bouton).nth(1).click();
        await page.getByRole("button", { name: titre + " · 2", exact: true }).click();
        const dialog = page.getByRole("dialog", { name: titre });
        const cartes = dialog.locator(".choice-grid > div");
        await cartes.nth(1).waitFor();
        const avant = await cadre(dialog);
        const largeur = (await cartes.nth(1).boundingBox()).width;
        await cartes.first().getByRole("button").click();
        assert.equal(await cartes.count(), 1);
        assert.equal((await cartes.first().boundingBox()).width, largeur);
        assert.deepEqual(await cadre(dialog), avant, titre);
        await cartes.first().getByRole("button").click();
        await dialog.getByText("Aucun produit sélectionné.").waitFor();
        assert.deepEqual(await cadre(dialog), avant, titre);
        await page.keyboard.press("Escape");
        await dialog.waitFor({ state: "hidden" });
      }

      await page.goto(base + "/app/quotes/3", { waitUntil: "networkidle" });
      await page.getByRole("button", { name: "Ajouter des produits", exact: true }).first().click();
      const finition = page.locator(".quote-finish-dialog");
      const positions = () => Promise.all([
        cadre(finition),
        finition.locator("[data-slot=dialog-footer] button").boundingBox(),
      ]);
      let liberer;
      const attente = new Promise((ok) => { liberer = ok; });
      await page.route("**/app/catalog?kind=product&produit=*", async (route) => {
        await attente;
        await route.continue();
      });
      let avant;
      try {
        await page.locator(".catalogue-pane .catalogue-add").first().click();
        await finition.locator(".finish-body[role=status]").waitFor();
        avant = await positions();
      } finally { liberer(); }
      const pieces = finition.locator(".room-options");
      await pieces.waitFor();
      assert.deepEqual(await positions(), avant, "Chargement de la finition");
      await pieces.getByRole("checkbox", { name: /Grand salon/ }).check();
      await pieces.getByRole("checkbox", { name: "Salle à manger" }).check();
      await finition.getByRole("button", { name: "Ajouter à 2 pièces" }).waitFor();
      assert.deepEqual(await positions(), avant, "Sélection de plusieurs pièces");
    } finally { await page.close(); }
  }
}
