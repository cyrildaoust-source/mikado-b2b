import assert from "node:assert/strict";
import { ouvrir } from "./ouvrir.mjs";

const bouton = (page, name) => page.getByRole("button", { name, exact: true });
const lien = (page) => page.getByRole("link", { name: "Ouvrir le moodboard" });
const devis = "/app/quotes/3";

export default async function (browser, base) {
  const page = await ouvrir(browser, base, devis);
  const dialogue = page.getByRole("dialog");
  const option = page.getByRole("checkbox", { name: "Inclure le journal" });
  const planche = page.locator(".mbe-board");
  const journal = () => bouton(page, "Journal du projet").click();
  const presenter = async (avec) => {
    assert.equal(await option.isChecked(), false);
    if (avec) await option.press("Space");
    await page.locator(".mbe-present").click();
    const premiere = page.locator('.mbe-present-slide[aria-hidden="false"]');
    await premiere.waitFor();
    assert.equal(await premiere.locator(".mbe-journal-table").count(), Number(avec));
    if (avec) {
      assert.match(await premiere.innerText(), /Passage élargi/);
      assert.doesNotMatch(await premiere.innerText(), /Rendu 01/);
      const legende = await premiere.locator("caption").boundingBox();
      assert.ok(legende.height < 60 && legende.width > 160, "Légende illisible sur téléphone");
    } else {
      assert.equal(await page.locator(".mbe-present-view").getByText("Passage élargi").count(), 0);
    }
    if (avec) {
      // Un téléphone peut refuser le plein écran. Le bandeau du site ne doit
      // ni intercepter « Quitter », ni récupérer le focus au clavier.
      const quitter = bouton(page, "Quitter");
      await quitter.focus();
      await page.keyboard.press("Tab");
      assert.ok(await premiere.locator(".mbe-journal-frame").evaluate((el) => el === document.activeElement));
      await quitter.click();
    } else {
      await page.keyboard.press("Escape");
    }
    await page.locator(".mbe-present-view").waitFor({ state: "hidden" });
    assert.equal(await option.isChecked(), false);
  };
  try {
    await bouton(page, "Projet").click();
    await page.getByRole("menuitem", { name: "Journal du projet" }).click();
    for (const nom of ["Esquisse 01", "Rendu 01"]) {
      await bouton(page, "Ajouter une étape").click();
      await bouton(dialogue, nom).click();
      await bouton(dialogue, "Prévoir cette étape").click();
      await dialogue.waitFor({ state: "hidden" });
    }
    await bouton(page, "Ajouter une étape").click();
    await dialogue.locator("input").fill(" esquisse   ０１ ");
    assert.ok(await bouton(dialogue, "Prévoir cette étape").isDisabled());
    await bouton(dialogue, "Annuler").click();
    await lien(page).click();
    await planche.waitFor();
    assert.equal(await option.count(), 0);
    await bouton(page, "Page").click();
    await bouton(page, "Texte").click();
    const texte = page.getByRole("textbox", { name: "Texte de la planche" });
    await texte.fill("Nouvelle implantation");
    await texte.press("Escape");
    await journal();
    await page.getByRole("button", { name: /Associer les planches.*Esquisse 01/ }).click();
    await dialogue.locator("textarea").fill("Passage élargi");
    assert.equal(await dialogue.locator("input").count(), 0, "Le nom est déjà connu");
    await bouton(dialogue, "Conserver les planches").click();
    await dialogue.waitFor({ state: "hidden", timeout: 30000 });
    assert.equal(await page.getByText("Esquisse 01", { exact: true }).count(), 1);
    await page.getByRole("button", { name: /planche.*Esquisse 01/ }).click();
    await dialogue.locator("img").waitFor();
    await bouton(dialogue, "Retour au journal").click();
    await lien(page).click();
    await planche.getByText("Nouvelle implantation").waitFor();
    await page.evaluate(() => {
      Object.defineProperty(Element.prototype, "requestFullscreen", { value: undefined, configurable: true });
    });
    await presenter(false);
    await page.setViewportSize({ width: 390, height: 844 });
    await presenter(true);
    await presenter(false);

    // Si les planches sont déjà prêtes, l’étape peut être créée en un seul geste.
    await journal();
    await bouton(page, "Ajouter une étape").click();
    await bouton(dialogue, "Esquisse 02").click();
    await dialogue.getByRole("checkbox", { name: /Associer les planches actuelles/ }).click();
    await bouton(dialogue, "Conserver les planches").click();
    await dialogue.waitFor({ state: "hidden", timeout: 30000 });
    await page.reload({ waitUntil: "networkidle" });
    await page.getByRole("button", { name: /planche.*Esquisse 02/ }).waitFor();
    assert.equal(await page.locator(".journal-row button").count(), 2);

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(base + devis, { waitUntil: "networkidle" });
    await bouton(page, "Projet").click();
    await page.getByRole("menuitem", { name: "Archiver", exact: true }).click();
    await bouton(page.getByRole("alertdialog"), "Archiver").click();
    await page.waitForURL(/\/app\/devis/);
    await page.goto(base + devis, { waitUntil: "networkidle" });
    await bouton(page, "Projet").click();
    await page.getByRole("menuitem", { name: "Journal du projet" }).click();
    await page.getByRole("button", { name: /planche.*Esquisse 02/ }).waitFor();
    assert.equal(await lien(page).count(), 0);
    assert.equal(await bouton(page, "Ajouter une étape").count(), 0);
    assert.equal(await page.getByRole("button", { name: /Retirer Rendu/ }).count(), 0);
  } finally {
    await page.close();
  }
}
