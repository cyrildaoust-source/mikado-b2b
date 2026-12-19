import assert from "node:assert/strict";
import { ouvrir } from "./ouvrir.mjs";

async function confirmation(page) {
  await page.getByRole("button", { name: "Projet", exact: true }).click();
  await page.getByRole("menuitem", { name: "Archiver", exact: true }).click();
  return page.getByRole("alertdialog", { name: "Archiver ce devis ?" });
}

// L'onglet qui confirme en retard ne peut pas écraser la décision de l'autre,
// même si le devis est entre-temps revenu au même statut et à la même version.
export default async function (browser, base) {
  const path = "/app/quotes/1";
  const a = await ouvrir(browser, base, path);
  const b = await a.context().newPage();
  const confirmer = (dialog) => dialog.getByRole("button", { name: "Archiver" }).click();
  const restaurer = async () => {
    await a.getByRole("button", { name: "Restaurer le devis" }).click();
    await a.getByText("Devis restauré.", { exact: true }).waitFor();
  };
  const conflit = async (dialog) => {
    await confirmer(dialog);
    await b.getByRole("alert").filter({ hasText: "Le devis a changé" }).waitFor();
    await dialog.waitFor({ state: "hidden" });
    assert.equal(new URL(b.url()).pathname, path);
  };
  try {
    await b.goto(base + path, { waitUntil: "networkidle" });
    const premier = await confirmation(b);
    const perte = await confirmation(a);
    const cadre = await perte.boundingBox();
    await perte.getByRole("radio", { name: "Projet perdu" }).check();
    await perte.getByRole("combobox").selectOption("delay");
    await perte.getByRole("textbox").fill("Report en janvier");
    assert.deepEqual(await perte.boundingBox(), cadre, "Le motif de perte redimensionne la fenêtre");
    await confirmer(perte);
    await a.waitForURL(/\/app\/devis/);
    await conflit(premier);
    await b.reload({ waitUntil: "networkidle" });
    await b.getByText(/Délai trop long.*Report en janvier/).waitFor();
    const piece = b.locator(".quote-lot:has(.room-fold)").first();
    const repli = piece.locator(".room-fold");
    assert.equal(await repli.getAttribute("aria-expanded"), "false");
    await repli.click();
    await piece.locator(".product-row").first().waitFor();
    assert.equal(await piece.locator("input:enabled, textarea:enabled, select:enabled, button:enabled:not(.room-fold)").count(), 0);
    await repli.click();
    assert.equal(await piece.locator(".product-row:visible").count(), 0);
    await b.getByRole("button", { name: "Projet", exact: true }).click();
    await b.getByRole("menuitem", { name: "Aperçu client" }).click();
    const apercu = b.getByRole("dialog", { name: "Aperçu client" });
    await apercu.getByRole("region", { name: "Aperçu client" }).waitFor();
    assert.equal(await apercu.getByRole("button", { name: "Préparer le partage" }).count(), 0);
    await b.keyboard.press("Escape");
    await apercu.waitFor({ state: "hidden" });

    await a.goto(base + path, { waitUntil: "networkidle" });
    await restaurer();
    await b.reload({ waitUntil: "networkidle" });
    const second = await confirmation(b);
    const archivage = await confirmation(a);
    await confirmer(archivage);
    await a.waitForURL(/\/app\/devis/);
    await archivage.waitFor({ state: "detached" });
    const avis = a.getByRole("listitem").filter({ hasText: /Devis « .+ » archivé\./ });
    await avis.getByRole("button", { name: "Annuler", exact: true }).click();
    await a.getByText("Devis restauré.", { exact: true }).waitFor();
    await conflit(second);
    await b.reload({ waitUntil: "networkidle" });
    assert.ok(await b.getByLabel("Nom du projet", { exact: true }).isEditable());
  } finally {
    await b.close();
    await a.close();
  }
}
