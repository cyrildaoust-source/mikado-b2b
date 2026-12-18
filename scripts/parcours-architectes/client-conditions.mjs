import assert from "node:assert/strict";
import { ouvrir } from "./ouvrir.mjs";

export default async function clientConditions(browser, base) {
  for (const format of [{ width: 1440, height: 900 }, { width: 320, height: 568 }]) {
    const page = await ouvrir(browser, base, "/app/quotes/2", format);
    try {
      const bandeau = page.locator(".coords-band");
      const modifier = bandeau.getByRole("button", { name: /Modifier/ });
      const fiche = page.getByRole("dialog", { name: "Client et conditions" });
      // Le devis reste mesurable même lorsqu’il est masqué aux lecteurs d’écran.
      const positions = () => Promise.all([
        bandeau.locator("button").boundingBox(),
        page.locator("#recapitulatif").boundingBox(),
      ]);
      await modifier.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
      const avant = await positions();
      const [bouton] = avant;
      await page.mouse.move(bouton.x + bouton.width / 2, bouton.y + bouton.height / 2);
      await page.mouse.down();
      await modifier.evaluate(async (el) => {
        await Promise.allSettled(el.getAnimations().map((a) => a.finished));
      });
      assert.deepEqual(await positions(), avant, "Le bouton ou le devis bouge à l’appui");
      await page.mouse.up();

      await fiche.and(page.locator(":focus-within")).waitFor();
      assert.deepEqual(await positions(), avant, "L’ouverture déplace le devis");
      const cadre = await fiche.boundingBox();
      assert.ok(cadre.width <= 576 && cadre.x >= 0 && cadre.x + cadre.width <= format.width);
      assert.ok(await fiche.evaluate((el) => el.scrollWidth <= el.clientWidth));
      const terminer = fiche.getByRole("button", { name: "Terminé", exact: true });
      const action = await terminer.boundingBox();
      const note = fiche.getByRole("button", { name: "Note visible sur le devis" });
      for (const expanded of ["true", "false"]) {
        await note.click();
        await note.and(fiche.locator(`[aria-expanded="${expanded}"]`)).waitFor();
        assert.deepEqual(await fiche.boundingBox(), cadre, "La note redimensionne la fiche");
        assert.deepEqual(await terminer.boundingBox(), action, "La note déplace le bouton Terminé");
      }

      await page.keyboard.press("Escape");
      await modifier.and(page.locator(":focus")).waitFor();
      assert.deepEqual(await positions(), avant, "La fermeture déplace le devis");
      await page.keyboard.press("Enter");
      await fiche.getByRole("button", { name: "Modifier le client" }).click();
      const client = page.getByRole("dialog", { name: "Client et adresses" });
      await client.getByRole("button", { name: "Annuler" }).click();
      await fiche.getByRole("button", { name: "Fermer", exact: true }).click();
      await modifier.and(page.locator(":focus")).waitFor();
      assert.deepEqual(await positions(), avant, "Le retour de la fiche client déplace le devis");

      await page.locator(".quote-header").getByRole("button", { name: "Partager" }).click();
      await page.getByRole("button", { name: "Compléter d'abord" }).click();
      const livraison = fiche.getByRole("textbox", { name: /Livraison souhaitée/ });
      await livraison.and(page.locator(":focus")).waitFor();
      assert.ok(await livraison.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return r.top >= 0 && r.bottom <= innerHeight;
      }));
    } finally { await page.close(); }
  }
}
