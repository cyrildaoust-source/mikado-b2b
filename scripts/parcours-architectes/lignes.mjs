import assert from "node:assert/strict";
import { ouvrir, ouvrirPieces } from "./ouvrir.mjs";

export default async function lignes(browser, base) {
  const page = await ouvrir(browser, base, "/app/quotes/2");
  const button = (name) => page.getByRole("button", { name, exact: true });
  const add = page.getByRole("button", { name: "Ajouter une ligne personnalisée" });
  const dialog = page.getByRole("dialog");
  const submit = (name) => dialog.getByRole("button", { name, exact: true }).click();
  const name = dialog.getByLabel("Désignation");
  const net = dialog.getByLabel("Prix hors TVA");
  const gross = dialog.getByLabel("Prix TVAc");
  const cost = dialog.getByLabel(/Coût interne/);
  const brand = dialog.getByLabel(/Marque/);
  const room = dialog.getByRole("combobox", { name: "Pièce" });
  const shipping = dialog.getByRole("checkbox", { name: "Article à livrer" });
  const save = async (action) => {
    await Promise.all([
      page.waitForResponse((response) =>
        response.request().method() === "POST" && response.ok() &&
        new URLSearchParams(response.request().postData()).get("intent") === "save"),
      action(),
    ]);
    await page.getByText(/^Enregistré le/).first().waitFor();
    await page.reload({ waitUntil: "networkidle" });
    await ouvrirPieces(page);
  };
  const title = "Banquette sur mesure";
  const menu = button("Autres actions pour " + title);
  try {
    await add.click();
    await name.fill(title);
    await submit("Ajouter la ligne");
    assert.equal(await net.getAttribute("aria-invalid"), "true");
    await gross.fill("121,03");
    assert.equal(await net.inputValue(), "100,02");
    await cost.pressSequentially("a67,899");
    assert.equal(await cost.inputValue(), "67,89");
    await brand.fill("Atelier");
    await dialog.getByLabel("Description").fill("En chêne massif");
    assert.equal(await shipping.isChecked(), false);
    await dialog.locator("button[data-field=room]").waitFor();
    const [a, b] = await Promise.all([brand.boundingBox(), room.boundingBox()]);
    assert.equal(a.y, b.y);
    assert.equal(a.height, b.height);
    await room.click();
    await page.getByRole("option", { name: "Salle à manger" }).click();
    for (const width of [390, 320, 1440]) {
      await page.setViewportSize({ width, height: 800 });
      assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth));
      const [left, right] = await Promise.all([net.boundingBox(), gross.boundingBox()]);
      assert.equal(left.y, right.y);
      assert.ok(left.x + left.width < right.x);
    }
    await save(() => submit("Ajouter la ligne"));
    const section = page.locator(".quote-lot").filter({ has: button(title) });
    await section.getByLabel("Nom de la pièce Salle à manger").waitFor();
    const qty = page.getByLabel("Quantité " + title);
    const discount = page.getByLabel("Remise " + title);
    await save(async () => {
      await qty.fill("3");
      await discount.fill("10");
      await discount.blur();
    });
    await menu.click();
    await page.getByRole("menuitem", { name: "Modifier la ligne personnalisée" }).click();
    assert.equal(await gross.inputValue(), "121,03");
    assert.equal(await cost.inputValue(), "67,89");
    assert.equal(await brand.inputValue(), "Atelier");
    assert.equal(await dialog.getByLabel("Description").inputValue(), "En chêne massif");
    assert.equal(await shipping.isChecked(), false);
    await net.fill("200");
    await cost.fill("");
    await save(() => submit("Enregistrer"));
    assert.equal(await qty.inputValue(), "3");
    assert.equal(await discount.inputValue(), "10");
    await button(title).click();
    assert.equal(await gross.inputValue(), "242,00");
    assert.equal(await cost.inputValue(), "");
    await submit("Annuler");

    await menu.click();
    await page.getByRole("menuitem", { name: "Ajouter une option" }).click();
    await button("Saisir une option libre").click();
    await name.fill("Coussin amovible");
    await gross.fill("60,50");
    assert.equal(await net.inputValue(), "50,00");
    assert.equal(await shipping.isChecked(), false);
    await save(() => submit("Ajouter l'option"));
    assert.equal(await page.getByRole("checkbox", { name: /Inclure l’option Coussin amovible/ }).isChecked(), false);
    await button("Coussin amovible").click();
    assert.equal(await gross.inputValue(), "60,50");
    await submit("Annuler");

    await button("Nouveau devis").click();
    await page.waitForURL((url) => url.pathname.startsWith("/app/quotes/") && url.pathname !== "/app/quotes/2");
    await page.setViewportSize({ width: 390, height: 844 });
    await add.click();
    await name.fill("Meuble sur mesure");
    await gross.fill("1210");
    assert.equal(await net.inputValue(), "1000,00");
    assert.equal(await shipping.isChecked(), false);
    await submit("Ajouter la ligne");
    await button("Meuble sur mesure").waitFor();
  } finally { await page.close(); }
}
