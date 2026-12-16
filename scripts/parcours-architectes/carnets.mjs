import assert from "node:assert/strict";
import { ouvrir } from "./ouvrir.mjs";

const bouton = (page, name) => page.getByRole("button", { name, exact: true });
const enregistré = (page) => page.getByText("Enregistré", { exact: true }).waitFor();

const toile = (page) => page.locator(".cn-whiteboard canvas.interactive");
const champ = (page) => page.locator(".cn-whiteboard textarea.excalidraw-wysiwyg:focus");

export async function ajouterTexte(page, tactile = false) {
  const outil = page.locator('label:has([data-testid="toolbar-text"])');
  const cadre = await toile(page).boundingBox();
  const position = { x: cadre.width / 2 - 48, y: cadre.height / 2 - 12 };
  if (tactile) {
    await outil.tap();
    await toile(page).tap({ position });
  } else {
    await outil.click();
    await toile(page).click({ position });
  }
  await champ(page).waitFor();
}

// Le texte est rendu sur le canevas. Le rouvrir dans l'éditeur natif
// après rechargement vérifie à la fois son contenu et sa réédition.
export async function lireTexte(page, texte) {
  await toile(page).click();
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Enter");
  await champ(page).waitFor();
  assert.equal(await champ(page).inputValue(), texte);
  return champ(page);
}

export async function enregistrerTexte(page) {
  const reponse = page.waitForResponse((res) =>
    res.url().endsWith("/api") && res.request().postData()?.includes('"save-page"'));
  await page.keyboard.press("Escape");
  const res = await reponse;
  assert.equal(res.status(), 200);
  await enregistré(page);
  return res.request().postDataJSON().content.scene.elements.filter((e) => e.type === "text");
}

async function remplacer(page, avant, apres, conflit = false) {
  const zone = await lireTexte(page, avant);
  await zone.fill(apres);
  if (conflit) await page.keyboard.press("Escape");
  else {
    const [note] = await enregistrerTexte(page);
    assert.equal(note.text, apres);
  }
}

export default async function (browser, base) {
  const page = await ouvrir(browser, base, "/app/carnets");
  let mobile;

  try {
    await bouton(page, "Nouveau tableau blanc").click();
    const titre = page.getByRole("textbox", { name: "Titre du carnet" });

    const renommer = async (nom) => {
      await titre.fill(nom);
      await titre.press("Enter");
      await enregistré(page);
    };

    await renommer("Baies");
    await ajouterTexte(page);
    await page.keyboard.type("180 cm");
    const [note] = await enregistrerTexte(page);
    assert.equal(note.text, "180 cm");
    await page.reload({ waitUntil: "networkidle" });
    await lireTexte(page, "180 cm");
    await page.keyboard.press("Escape");
    await renommer("Baies nord");
    await renommer("Baies");
    await remplacer(page, "180 cm", "185 cm");
    await page.keyboard.press("Control+z");
    await remplacer(page, "180 cm", "185 cm");
    await page.reload({ waitUntil: "networkidle" });
    assert.equal(await titre.inputValue(), "Baies");

    mobile = await ouvrir(browser, base, new URL(page.url()).pathname, { width: 375, height: 700 });
    await remplacer(page, "185 cm", "190 cm");
    await remplacer(mobile, "185 cm", "Relevé de chantier", true);
    const garder = bouton(mobile, "Conserver les deux versions");
    await garder.waitFor();
    mobile.on("dialog", (dialog) => dialog.accept());

    // Un brouillon en conflit doit rester disponible jusqu'au choix explicite.
    for (let i = 0; i < 2; i++) {
      await mobile.reload({ waitUntil: "networkidle" });
      await garder.waitFor();
      await lireTexte(mobile, "Relevé de chantier");
      await mobile.keyboard.press("Escape");
    }

    const box = await garder.boundingBox();
    assert.ok(box && box.x >= 0 && box.x + box.width <= 375 && box.y + box.height <= 700);
    await garder.tap();
    await mobile.getByText("Votre version a été ajoutée en fin de carnet.").waitFor();
    await page.reload({ waitUntil: "networkidle" });
    await lireTexte(page, "190 cm");
    await page.keyboard.press("Escape");
    await bouton(page, "Page suivante").click();
    await lireTexte(page, "Relevé de chantier");
    await page.keyboard.press("Escape");
  } finally {
    await mobile?.close();
    await page.close();
  }
}
