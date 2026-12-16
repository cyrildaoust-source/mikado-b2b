import assert from "node:assert/strict";
import { ouvrir } from "./ouvrir.mjs";

const bouton = (page, name) => page.getByRole("button", { name, exact: true });
const enregistré = (page) => page.getByText("Enregistré", { exact: true }).waitFor();

async function saisir(page, texte) {
  await page.getByRole("radio", { name: "Texte", exact: true }).click();
  await page.getByRole("region", { name: "Page 1" }).locator(".cn-sheet").click({ position: { x: 65, y: 80 } });
  await page.getByRole("textbox", { name: "Texte", exact: true }).fill(texte);
}

export default async function (browser, base) {
  const page = await ouvrir(browser, base, "/app/carnets");
  let mobile;

  try {
    await bouton(page, "Nouveau carnet").click();
    const titre = page.getByRole("textbox", { name: "Titre du carnet" });

    const renommer = async (nom) => {
      await titre.fill(nom);
      await titre.press("Enter");
      await enregistré(page);
    };

    await renommer("Baies");
    await saisir(page, "180 cm");
    await enregistré(page);
    assert.ok(await page.getByRole("textbox", { name: "Texte", exact: true }).evaluate((el) => el === document.activeElement));
    await page.reload({ waitUntil: "networkidle" });
    await page.getByText("180 cm").waitFor();
    await renommer("Baies nord");
    await renommer("Baies");
    await saisir(page, "185 cm");
    await bouton(page, "Annuler").click();
    await page.getByText("180 cm").waitFor();
    await saisir(page, "185 cm");
    await enregistré(page);
    await page.reload({ waitUntil: "networkidle" });
    assert.equal(await titre.inputValue(), "Baies");
    await page.getByText("185 cm").waitFor();

    mobile = await ouvrir(browser, base, new URL(page.url()).pathname, { width: 375, height: 700 });
    await bouton(mobile, "Modifier").tap();
    await saisir(page, "190 cm");
    await enregistré(page);
    await saisir(mobile, "Relevé de chantier");
    const garder = bouton(mobile, "Conserver les deux versions");
    await garder.waitFor();
    mobile.on("dialog", (dialog) => dialog.accept());

    // Un brouillon en conflit doit rester disponible jusqu'au choix explicite.
    for (let i = 0; i < 2; i++) {
      await mobile.reload({ waitUntil: "networkidle" });
      await garder.waitFor();
      await mobile.getByText("Relevé de chantier").waitFor();
    }

    const box = await garder.boundingBox();
    assert.ok(box && box.x >= 0 && box.x + box.width <= 375 && box.y + box.height <= 700);
    await garder.tap();
    await mobile.getByText("Votre version a été ajoutée en fin de carnet.").waitFor();
    await page.reload({ waitUntil: "networkidle" });
    await page.getByRole("region", { name: "Page 1" }).getByText("190 cm").waitFor();
    await page.getByRole("region", { name: "Page 2" }).getByText("Relevé de chantier").waitFor();
  } finally {
    await mobile?.close();
    await page.close();
  }
}
