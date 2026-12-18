import assert from "node:assert/strict";
import { ouvrir } from "./ouvrir.mjs";

async function position(fenetre, action) {
  const cadre = await fenetre.boundingBox();
  const bouton = await action.boundingBox();
  assert.ok(cadre.x >= 0 && cadre.x + cadre.width <= fenetre.page().viewportSize().width);
  assert.ok(bouton.y >= cadre.y && bouton.y + bouton.height <= cadre.y + cadre.height);
  assert.ok(await fenetre.evaluate((el) =>
    [el, ...el.querySelectorAll(".modal-scroll, .cn-quotes")].every((e) => e.scrollWidth <= e.clientWidth + 1)),
  "Débordement horizontal dans la fenêtre");
  return [cadre, bouton];
}

export default async function fenetres(browser, base) {
  for (const format of [{ width: 1440, height: 900 }, { width: 320, height: 568 }]) {
    const page = await ouvrir(browser, base, "/app/demandes", format);
    try {
      await page.getByRole("button", { name: "Nouvelle demande" }).click();
      const dialogue = page.getByRole("dialog");
      const envoyer = dialogue.getByRole("button", { name: "Envoyer à Mikado Pro" });
      const initiale = await position(dialogue, envoyer);
      for (const type of ["models3d", "marque", "autre"]) {
        await dialogue.locator("select[name=kind]").selectOption(type);
        assert.deepEqual(await position(dialogue, envoyer), initiale, "Le type de demande déplace les actions");
      }
      await page.keyboard.press("Escape");

      await page.goto(base + "/app/carnets", { waitUntil: "networkidle" });
      await page.getByRole("button", { name: "Nouveau tableau blanc" }).click();
      await page.locator(".cn-project").waitFor();
      await page.locator(".cn-more").first().click();
      await page.getByRole("menuitem", { name: /Rattacher à un projet/ }).click();
      const recherche = dialogue.getByLabel("Chercher un projet");
      await dialogue.locator(".cn-quotes button").first().waitFor();
      const avant = await position(dialogue, recherche);
      await recherche.fill("zzintrouvable143");
      await dialogue.getByText("Aucun projet trouvé.").waitFor();
      assert.deepEqual(await position(dialogue, recherche), avant, "La recherche déplace le champ du carnet");
    } finally { await page.close(); }
  }
}
