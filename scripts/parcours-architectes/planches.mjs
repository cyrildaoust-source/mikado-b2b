import assert from "node:assert/strict";
import { ouvrir } from "./ouvrir.mjs";

const chemin = "/app/quotes/3/moodboard";
const bouton = (page, name) => page.getByRole("button", { name, exact: true });
const enregistré = (page) => page.getByText("Enregistré", { exact: true }).waitFor();
async function ajouterTexte(page, texte) {
  await bouton(page, "Texte").click();
  const zone = page.getByRole("textbox", { name: "Texte de la planche" });
  await zone.fill(texte);
  await zone.press("Escape");
  await enregistré(page);
}

export default async function (browser, base) {
  const page = await ouvrir(browser, base, chemin);
  try {
    await bouton(page, "Page").click();
    await ajouterTexte(page, "Noyer clair");
    await page.locator(".mbe-board").click({ position: { x: 10, y: 10 } });
    assert.ok(await bouton(page, "Couleur").isVisible());
    await bouton(page, "Actions de la page").click();
    await page.getByRole("menuitem", { name: "Supprimer la page", exact: true }).click();
    const suppression = page.getByRole("listitem").filter({ has: page.getByText("Page supprimée.", { exact: true }) });
    await bouton(suppression, "Annuler").click();
    await enregistré(page);
    await page.reload({ waitUntil: "networkidle" });
    await bouton(page, "Page 2").click();
    assert.ok(await page.locator(".mbe-board").getByText("Noyer clair").isVisible());

    const autre = await ouvrir(browser, base, chemin);
    try {
      await ajouterTexte(page, "Finition du salon");
      await autre.getByRole("tab", { name: "Salle à manger" }).click();
      await ajouterTexte(autre, "Chêne massif");
      await page.reload({ waitUntil: "networkidle" });
      await bouton(page, "Page 2").click();
      assert.ok(await page.locator(".mbe-board").getByText("Finition du salon").isVisible());
      await page.getByRole("tab", { name: "Salle à manger" }).click();
      assert.ok(await page.locator(".mbe-board").getByText("Chêne massif").isVisible());
    } finally {
      await autre.close();
    }
  } finally {
    await page.close();
  }
}
