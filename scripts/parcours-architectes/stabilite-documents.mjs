import assert from "node:assert/strict";
import { ouvrir } from "./ouvrir.mjs";

export default async function documents(browser, base) {
  for (const format of [{ width: 1440, height: 900 }, { width: 320, height: 568 }]) {
    const page = await ouvrir(browser, base, "/app/quotes/2", format);
    const fenetre = page.getByRole("dialog").filter({ has: page.locator(".modal-scroll") });
    const projet = async (name) => {
      await page.getByRole("button", { name: "Projet", exact: true }).click();
      await page.getByRole("menuitem", { name, exact: true }).click();
      await fenetre.waitFor();
    };
    const position = () => fenetre.evaluate((el) => {
      const cadre = (e) => {
        const { x, y, width, height } = e.getBoundingClientRect();
        return [x, y, width, height];
      };
      return [cadre(el), ...[...el.querySelectorAll(".modal-actions > *")].map(cadre)];
    });
    try {
      await projet("Documents");
      const initiale = await position();
      const modeles = fenetre.locator(".presentation-model");
      for (const i of [1, 2, 0]) {
        await modeles.nth(i).click();
        await modeles.nth(i).locator('[role=radio][aria-checked=true]').waitFor({ state: "attached" });
        assert.deepEqual(await position(), initiale, "Le modèle déplace les actions du document");
        assert.equal(await fenetre.locator("a[download]").count(), i === 1 ? 0 : 1);
      }
      await page.keyboard.press("Escape");
      await fenetre.waitFor({ state: "hidden" });

      await page.route("**/app/quotes/2/verification", (r) =>
        r.fulfill({ status: 503, json: { error: "Catalogue indisponible" } }), { times: 1 });
      await projet("Vérifier le devis");
      await fenetre.getByRole("alert").waitFor();
      const erreur = await position();
      await fenetre.getByRole("button", { name: "Relire le catalogue" }).click();
      await fenetre.locator(".quote-check-tiles").waitFor();
      await fenetre.locator(".modal-actions").evaluate((el) =>
        Promise.allSettled(el.getAnimations({ subtree: true }).map((a) => a.finished)));
      assert.deepEqual(await position(), erreur, "La relecture déplace la fenêtre de vérification");
    } finally { await page.close(); }
  }
}
