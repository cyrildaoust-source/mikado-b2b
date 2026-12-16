import assert from "node:assert/strict";
import { ouvrir } from "./ouvrir.mjs";

export default async function clavier(browser, base) {
  const bureau = await ouvrir(browser, base, "/app/quotes/3");
  try {
    const passer = bureau.getByRole("button", { name: "Aller au devis" });
    await passer.focus();
    await bureau.keyboard.press("Enter");
    assert.ok(await bureau.getByLabel("Nom du projet", { exact: true }).evaluate((e) => e === document.activeElement));
  } finally { await bureau.close(); }

  for (const reducedMotion of ["no-preference", "reduce"]) await volet(browser, base, reducedMotion);
  await destinationEtFinition(browser, base);
  const fiche = await ouvrir(browser, base, "/app/catalogue/201", { width: 640, height: 360, mobile: false });
  try {
    await fiche.getByRole("button", { name: "Demander un délai ferme" }).first().focus();
    await fiche.keyboard.press("Tab");
    await fiche.waitForFunction(() => {
      const el = document.activeElement;
      const r = el.getBoundingClientRect();
      return el.textContent.includes("Moss 0014") && el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    });
  } finally { await fiche.close(); }
}

async function destinationEtFinition(browser, base) {
  const page = await ouvrir(browser, base, "/app/quotes/3", { width: 320, height: 568 });
  try {
    await page.getByRole("button", { name: "Ajouter des produits", exact: true }).first().tap();
    const catalogue = page.getByRole("complementary", { name: "Catalogue" });
    const cible = catalogue.getByRole("combobox", { name: "Ajouter dans" });
    const piece = "Chambre des parents, dressing et salle de bain attenante";
    await cible.selectOption({ label: piece });
    const nom = catalogue.getByText(piece, { exact: true }).filter({ visible: true });
    await nom.waitFor();
    assert.ok(await nom.evaluate((el) => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight));
    assert.ok((await cible.boundingBox()).height >= 44);

    const recherche = catalogue.getByRole("searchbox", { name: "Rechercher un produit" });
    await recherche.fill("introuvablexyz");
    await catalogue.getByText("Aucun produit trouvé", { exact: true }).waitFor();
    await recherche.fill("Moss");
    await catalogue.getByRole("button", { name: /^Ajouter .*Develius Mellow EV8H .* dans Chambre des parents/ }).waitFor();
  } finally { await page.close(); }
}

async function volet(browser, base, reducedMotion) {
  const page = await ouvrir(browser, base, "/app/quotes/3", { width: 390, height: 844 });
  try {
    await page.emulateMedia({ reducedMotion });
    const ajouter = page.getByRole("button", { name: "Ajouter des produits", exact: true }).first();
    await ajouter.focus();
    const y = await page.evaluate(() => scrollY);
    await page.keyboard.press("Enter");
    await page.locator(".catalogue-pane.open .catalogue-card").first().waitFor();
    assert.equal(await page.locator(".catalogue-pane :focus").count(), 1);
    for (const touche of ["Shift+Tab", "Shift+Tab", "Tab", "Tab", "Tab", "Tab"]) {
      await page.keyboard.press(touche);
      assert.equal(await page.locator(".catalogue-pane :focus").count(), 1);
    }
    await page.keyboard.press("Escape");
    await page.locator(".catalogue-pane.open").waitFor({ state: "hidden" });
    assert.ok(await ajouter.evaluate((el) => document.activeElement === el));
    assert.equal(await page.evaluate(() => scrollY), y);
    await page.keyboard.press("Enter");
    await page.locator(".catalogue-pane.open .pane-close:focus").waitFor();
  } finally { await page.close(); }
}
