import assert from "node:assert/strict";
import { ouvrir } from "./ouvrir.mjs";

async function positions(dialog) {
  const footer = dialog.locator("footer");
  await footer.waitFor();
  assert.ok(await dialog.evaluate((el) =>
    [el, el.querySelector(".modal-scroll")].every((box) => box.scrollWidth <= box.clientWidth + 1)));
  const bouton = footer.getByRole("button").last();
  await bouton.evaluate(async (el) => {
    await Promise.allSettled(el.getAnimations().map((a) => a.finished));
  });
  const action = await bouton.boundingBox();
  assert.ok(action.y >= 0 && action.y + action.height <= dialog.page().viewportSize().height);
  return [await dialog.boundingBox(), await footer.boundingBox(), action];
}

export default async function stabiliteSaisie(browser, base) {
  for (const format of [{ width: 1440, height: 900 }, { width: 320, height: 568 }]) {
    const page = await ouvrir(browser, base, "/app/quotes/2", format);
    try {
      await page.getByRole("button", { name: "Ajouter un produit hors catalogue" }).click();
      const ligne = page.getByRole("dialog", { name: "Ajouter un produit hors catalogue" });
      const avant = await positions(ligne);
      await ligne.getByRole("button", { name: "Calculer au m²" }).click();
      await ligne.getByLabel("Surface (m²)").waitFor();
      assert.deepEqual(await positions(ligne), avant, "Le calcul au m² déplace la fenêtre ou ses actions");
      await ligne.getByRole("button", { name: "Ajouter le produit" }).click();
      await ligne.locator('[name="name"][aria-invalid=true]').waitFor();
      assert.deepEqual(await positions(ligne), avant, "Les erreurs déplacent les actions de la ligne");
      await ligne.getByRole("button", { name: "Annuler" }).click();

      await page.locator(".coords-band").getByRole("button", { name: /Modifier/ }).click();
      await page.getByRole("button", { name: "Modifier le client" }).click();
      const client = page.getByRole("dialog", { name: "Client et adresses" });
      const initial = await positions(client);
      const commande = client.getByRole("button", { name: /Pour la commande/ });
      if (await commande.getAttribute("aria-expanded") === "false") await commande.click();
      const memeAdresse = client.getByRole("checkbox", { name: "Facturation identique à la livraison" });
      await memeAdresse.uncheck();
      assert.equal(await client.locator(".postal-address").count(), 2);
      assert.deepEqual(await positions(client), initial, "La seconde adresse déplace la fiche");
      await commande.click();
      assert.deepEqual(await positions(client), initial, "Replier les adresses déplace la fiche");
      await client.locator('[name="lastName"]').fill("");
      await client.getByRole("button", { name: "Enregistrer le client" }).click();
      await client.locator('[name="lastName"][aria-invalid=true]').waitFor();
      assert.deepEqual(await positions(client), initial, "L’erreur sur le nom déplace les actions du client");
    } finally { await page.close(); }
  }
}
