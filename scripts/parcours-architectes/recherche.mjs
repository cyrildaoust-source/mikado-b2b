import assert from "node:assert/strict";
import { ouvrir } from "./ouvrir.mjs";

async function rechercheAvecTiroir(browser, base) {
  const page = await ouvrir(browser, base, "/app", { width: 320, height: 568 });

  try {
    const menu = page.locator("button.pro-nav-toggle");
    const chercher = page.getByRole("button", { name: "Rechercher" });
    const palette = page.getByRole("dialog", { name: "Rechercher" });
    const champ = palette.getByRole("combobox");
    const fermer = palette.getByRole("button", { name: "Fermer" });
    const attendreFocus = (cible) => cible.and(page.locator(":focus")).waitFor();

    // Un clavier externe peut ouvrir la recherche même avec le tiroir fermé.
    await menu.focus();
    await page.keyboard.press("Control+k");
    await attendreFocus(champ);
    await page.keyboard.press("Escape");
    await palette.waitFor({ state: "hidden" });
    await attendreFocus(menu);

    await menu.tap();
    await chercher.tap();
    await attendreFocus(champ);

    const cibles = await palette.locator("button, [role=option]").evaluateAll((els) =>
      els.map((el) => Math.min(el.offsetWidth, el.offsetHeight)),
    );

    assert.ok(cibles.length > 1 && cibles.every((taille) => taille >= 44));
    await fermer.tap();
    await palette.waitFor({ state: "hidden" });
    await attendreFocus(chercher);
    await chercher.tap();
    await attendreFocus(champ);
    await page.keyboard.press("Escape");
    await palette.waitFor({ state: "hidden" });
    await attendreFocus(chercher);
    await page.keyboard.press("Escape");
    await menu.waitFor();
    await attendreFocus(menu);
  } finally {
    await page.close();
  }
}

export default async function (browser, base) {
  await rechercheAvecTiroir(browser, base);
  const page = await ouvrir(browser, base, "/app");

  try {
    const palette = page.getByRole("dialog", { name: "Rechercher" });
    const champ = palette.getByRole("combobox");
    const chercher = async () => {
      await page.keyboard.press("Control+k");
      // Le champ est visible avant que la boîte capte les touches.
      await champ.and(page.locator(":focus")).waitFor();
    };
    await chercher();
    await page.keyboard.press("Control+k");
    await palette.waitFor({ state: "hidden" });
    await chercher();
    await champ.press("Tab");
    await palette.getByRole("button", { name: "Fermer" }).and(page.locator(":focus")).waitFor();
    await page.keyboard.press("Enter");
    await palette.waitFor({ state: "hidden" });
    assert.equal(page.url(), base + "/app");

    await chercher();

    const cadre = await palette.boundingBox();
    for (const nom of ["Société", "societe", "Société".normalize("NFD")]) {
      await champ.fill(nom);
      await palette.getByRole("option", { name: /Héronnière.*Ses devis/ }).waitFor();
      assert.equal(await palette.getByRole("group", { name: "Devis" }).getByRole("option").count(), 3);
    }

    await champ.fill("zzintrouvable143");
    await champ.press("Enter");
    await palette.getByText(/Aucun résultat pour/).waitFor();
    assert.deepEqual(await palette.boundingBox(), cadre, "Une recherche vide redimensionne la palette");
    assert.equal(await palette.getByRole("option", { name: /dans le catalogue/ }).count(), 1);

    // Entrée pendant la temporisation ne doit jamais rouvrir le devis précédent.
    await champ.fill("0003");
    await palette.getByRole("option", { name: /AAI-\d+-0003/ }).waitFor();
    await champ.fill("0001");
    await champ.press("Enter");
    await page.waitForURL(base + "/app/quotes/1");

    await chercher();
    const sku = "AND-EV8H-135557-A235FG6";
    await champ.fill(sku);
    await palette.getByRole("option", { name: /Develius Mellow EV8H/ }).click();

    const verifierFiche = async () => {
      await page.getByText("Référence " + sku, { exact: true }).waitFor();
      const url = new URL(page.url());
      assert.equal(url.searchParams.get("variante"), "920106");
      assert.equal(url.searchParams.get("devis"), "1");
      const ouvrirDevis = page.getByText("Ajouter au devis", { exact: true }).first();
      await ouvrirDevis.click();
      const choix = page.getByRole("combobox", { name: "Devis", exact: true });
      await choix.click();
      assert.equal(await page.getByRole("option", { selected: true }).getAttribute("data-value"), "1");
      await page.keyboard.press("Escape");
      assert.equal(await page.locator("#product-add").evaluate((form) => new FormData(form).get("quote")), "1");
      await ouvrirDevis.click();
    };

    await verifierFiche();
    // Même adresse, après modification locale de la finition.
    await page.getByRole("radio", { name: "Moss 0014" }).click();
    await chercher();
    await champ.fill(sku);
    await palette.getByRole("option", { name: /Tissu catégorie 6/ }).click();
    await verifierFiche();
    await page.reload({ waitUntil: "networkidle" });
    await verifierFiche();

    await chercher();
    await champ.fill("PF-L0020101");
    await palette.getByRole("option", { name: /Suspension Vertigo/ }).click();
    await page.getByText("Référence PF-L0020101", { exact: true }).waitFor();
    await page.goBack();
    await verifierFiche();
  } finally {
    await page.close();
  }
}
