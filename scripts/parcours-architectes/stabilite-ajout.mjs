import assert from "node:assert/strict";
import { ouvrir } from "./ouvrir.mjs";

export default async function stabiliteAjout(browser, base) {
  for (const format of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const page = await ouvrir(browser, base, "/app/catalogue", format);
    try {
      const ajouter = page.getByRole("button", { name: /Ajouter au devis.*Wave Pure/ });
      const fenetre = page.getByRole("dialog");
      const devis = fenetre.locator(".finish-quote [data-field=quote]");
      const pied = fenetre.locator("[data-slot=dialog-footer]");
      const action = pied.getByRole("button");
      const pieces = fenetre.locator(".room-options");
      const salle = pieces.getByRole("checkbox", { name: "Salle à manger" });
      const choisir = async (id) => {
        await devis.click();
        await page.locator(`[role=option][data-value="${id}"]`).click();
        await page.getByRole("listbox").waitFor({ state: "hidden" });
      };
      const positions = () => Promise.all([fenetre, devis, pied, action].map((el) => el.boundingBox()));
      await ajouter.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
      const haut = await page.evaluate(() => scrollY);
      await ajouter.click();
      await devis.waitFor();
      assert.ok(await action.isDisabled());
      const avant = await positions();
      const verifier = async (etape) => {
        assert.deepEqual(await positions(), avant, `Déplacement à ${format.width} px · ${etape}`);
        assert.equal(await page.evaluate(() => scrollY), haut);
        assert.ok(await fenetre.evaluate((el) =>
          [document.documentElement, el, el.querySelector(".finish-details")].every((e) => e.scrollWidth <= e.clientWidth + 1)));
      };

      // Garder les pièces en attente pour mesurer aussi l’état intermédiaire.
      let liberer;
      const attente = new Promise((ok) => { liberer = ok; });
      const requete = "**/app/catalog?kind=quote-rooms&devis=2";
      await page.route(requete, async (route) => {
        await attente;
        await route.continue();
      });
      try {
        await Promise.all([page.waitForRequest(requete), choisir(2)]);
        assert.ok(await action.isDisabled());
        await verifier("chargement des pièces");
      } finally { liberer(); }
      await salle.waitFor();
      await verifier("premier devis");
      await salle.check();
      await verifier("choix d’une pièce");
      await pieces.getByRole("checkbox", { name: /Grand salon/ }).check();
      assert.equal(await action.innerText(), "Ajouter à 2 pièces");
      await verifier("deux pièces");

      await choisir(3);
      await pieces.getByRole("checkbox", { name: /Chambre des parents/ }).waitFor();
      assert.ok(await pieces.getByRole("checkbox", { name: "À répartir" }).isChecked());
      assert.equal(await salle.isChecked(), false);
      await verifier("changement de devis");
      await choisir("new");
      assert.equal(await pieces.count(), 0);
      assert.equal(await action.innerText(), "Créer le devis");
      assert.ok(await action.isEnabled());
      await verifier("nouveau devis");
      await page.keyboard.press("Escape");
      await fenetre.waitFor({ state: "hidden" });
      assert.equal(await page.evaluate(() => scrollY), haut);
    } finally { await page.close(); }
  }
}
