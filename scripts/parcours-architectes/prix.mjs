import assert from "node:assert/strict";
import { ouvrir, ouvrirPieces } from "./ouvrir.mjs";

export default async function prix(browser, base) {
  const page = await ouvrir(browser, base, "/app/quotes/2");
  const saisir = async (champ, texte) => {
    await champ.click();
    await champ.selectText();
    await champ.pressSequentially(texte);
    await champ.blur();
  };
  const relire = async () => {
    await page.getByText(/^Enregistré le/).waitFor();
    await page.reload({ waitUntil: "networkidle" });
    await ouvrirPieces(page);
  };
  const recap = async () =>
    (await page.locator(".quote-summary").innerText()).replace(/[\u00a0\u202f]/g, " ");
  try {
    await page.getByRole("button", { name: "Ajouter un produit hors catalogue" }).click();
    const modal = page.getByRole("dialog");
    await modal.getByLabel("Désignation").fill("Table sur mesure");
    const prixInitial = modal.getByLabel("Prix hors TVA");
    const tvac = modal.getByLabel("Prix TVAc");
    await saisir(tvac, "121,03");
    assert.equal(await prixInitial.inputValue(), "100,02");
    await saisir(prixInitial, "a19.955e-");
    assert.equal(await prixInitial.inputValue(), "19,95");
    assert.equal(await tvac.inputValue(), "24,14");
    const livraison = modal.getByRole("checkbox", { name: "Article à livrer" });
    assert.equal(await livraison.isChecked(), false);
    await livraison.check();
    await modal.getByRole("button", { name: "Ajouter le produit" }).click();
    await modal.waitFor({ state: "hidden" });
    await ouvrirPieces(page);
    const montant = page.getByLabel("Prix Table sur mesure");
    await montant.waitFor();
    await relire();
    assert.equal(await montant.inputValue(), "19,95");
    assert.match(await recap(), /1 245,03 €/);

    await saisir(page.getByLabel("Remise Table d'appoint 03", { exact: false }), "7,5");
    await relire();
    assert.match(await recap(), /1 214,54 €/);
    await montant.fill("");
    assert.equal(await montant.getAttribute("aria-invalid"), "true");
    await saisir(page.getByLabel("Remise Table d'appoint 03", { exact: false }), "0");
    await relire();
    assert.equal(await montant.inputValue(), "19,95");

    await saisir(montant, "23.87");
    await page.locator(".coords-band").getByRole("button", { name: /Modifier/ }).click();
    await saisir(modal.getByLabel("Acompte %"), "32,01");
    await modal.getByRole("button", { name: "Terminé" }).click();
    await relire();
    await page.locator(".quote-summary").getByRole("button", { name: "Paiement" }).click();
    const total = await recap();
    assert.match(total, /1 250,00 €/);
    assert.match(total, /32,01 %\s+400,13 €/);
    assert.match(total, /67,99 %\s+849,87 €/);
  } finally {
    await page.close();
  }
}
