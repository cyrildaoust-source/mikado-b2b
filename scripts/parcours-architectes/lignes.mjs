import assert from "node:assert/strict";
import { ouvrir, ouvrirPieces } from "./ouvrir.mjs";

export default async function lignes(browser, base) {
  const page = await ouvrir(browser, base, "/app/quotes/2");
  const button = (name) => page.getByRole("button", { name, exact: true });
  const add = page.getByRole("button", { name: "Ajouter un produit hors catalogue" });
  const dialog = page.getByRole("dialog");
  const room = dialog.getByRole("combobox", { name: "Pièce", exact: true });
  const submit = (name) => dialog.getByRole("button", { name, exact: true }).click();
  const name = dialog.getByLabel("Désignation");
  const net = dialog.getByLabel("Prix hors TVA");
  const gross = dialog.getByLabel("Prix TVAc");
  const cost = dialog.getByLabel(/Coût interne/);
  const brand = dialog.getByLabel(/Marque/);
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
    await page.setViewportSize({ width: 568, height: 320 });
    await add.press("Enter");
    await room.and(page.locator(":focus")).waitFor();
    assert.ok(await room.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const view = el.closest(".modal-scroll").getBoundingClientRect();
      return box.top >= view.top && box.bottom <= view.bottom;
    }), "Sur un écran court, le premier champ actif est hors de la zone de saisie");
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    await page.setViewportSize({ width: 1440, height: 900 });
    await add.click();
    await room.waitFor();
    assert.equal(await room.locator("option:checked").innerText(), "À répartir");
    const paint = "Peinture des murs";
    await name.fill(paint);
    await submit("Calculer au m²");
    const surface = dialog.getByLabel("Surface (m²)");
    const rate = dialog.getByLabel("Prix HTVA/m²");
    await rate.fill("40");
    await surface.fill("0");
    await submit("Ajouter le produit");
    assert.equal(await surface.getAttribute("aria-invalid"), "true");
    await surface.fill("");
    await surface.pressSequentially("a12,509");
    assert.equal(await surface.inputValue(), "12,50");
    assert.match((await dialog.locator("output").innerText()).replace(/[\u00a0\u202f]/g, " "), /500,00 € HTVA\s+605,00 € TVAc/);
    for (const width of [320, 390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth));
    }
    await save(() => submit("Ajouter le produit"));
    const pending = page.locator("#lot-unassigned").filter({ has: button(paint) });
    await pending.getByRole("button", { name: "Modifier la surface de " + paint }).click();
    assert.equal(await surface.inputValue(), "12,50");
    assert.equal(await rate.inputValue(), "40,00");
    await surface.fill("15");
    await save(() => submit("Enregistrer"));
    await pending.getByText("15 m²", { exact: true }).waitFor();
    const inlinePrice = pending.getByLabel("Prix au m² de " + paint);
    assert.equal(await inlinePrice.inputValue(), "40,00");
    await inlinePrice.fill("42");
    await save(() => inlinePrice.press("Enter"));
    assert.equal(await inlinePrice.inputValue(), "42,00");
    assert.equal(await button(paint).count(), 1);
    await button(paint).click();
    await submit("Revenir au prix fixe");
    assert.equal(await net.inputValue(), "630,00");
    assert.equal(await gross.inputValue(), "762,30");
    await submit("Annuler");

    await page.locator(".room-tile").filter({ hasText: "Salle à manger" }).click();
    await add.click();
    await room.waitFor();
    assert.equal(await room.locator("option:checked").innerText(), "Salle à manger");
    await name.fill(title);
    await submit("Ajouter le produit");
    assert.equal(await net.getAttribute("aria-invalid"), "true");
    await gross.fill("121,03");
    assert.equal(await net.inputValue(), "100,02");
    await cost.pressSequentially("a67,899");
    assert.equal(await cost.inputValue(), "67,89");
    await brand.fill("Atelier");
    await dialog.getByLabel("Description").fill("En chêne massif");
    assert.equal(await shipping.isChecked(), false);
    for (const width of [390, 320, 1440]) {
      await page.setViewportSize({ width, height: 800 });
      assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth));
      // Une seule image pour les deux mesures, même si la fenêtre finit de se recentrer.
      const positions = await dialog.evaluate((el) =>
        ["net", "gross"].map((name) => el.querySelector(`[name="${name}"]`).getBoundingClientRect().toJSON()));
      assert.equal(positions[0].y, positions[1].y);
      assert.ok(positions[0].right < positions[1].x);
    }
    await save(() => submit("Ajouter le produit"));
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
    await page.getByRole("menuitem", { name: "Modifier le produit hors catalogue" }).click();
    await page.getByRole("dialog", { name: "Modifier le produit hors catalogue" }).waitFor();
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

    const convert = async (item, action) => {
      await button("Autres actions pour " + item).click();
      await save(() => page.getByRole("menuitem", { name: action, exact: true }).click());
    };
    const cushion = "Coussin amovible";
    await convert(cushion, "Transformer en variante");
    const radio = (item) => page.getByRole("radio", { name: "Retenir " + item, exact: true });
    assert.equal(await radio(title).isChecked(), true);
    await save(() => radio(cushion).click());
    assert.equal(await radio(title).isChecked(), false);
    await convert(cushion, "Transformer en option");
    assert.equal(await page.getByRole("checkbox", { name: /Inclure l’option Coussin amovible/ }).isChecked(), false);
    assert.equal(await radio(cushion).count(), 0);
    await button(cushion).click();
    assert.equal(await gross.inputValue(), "60,50");
    await submit("Annuler");

    await menu.click();
    await page.getByRole("menuitem", { name: "Proposer une variante" }).click();
    await button("Saisir une variante libre").click();
    await name.fill("Banquette en lin");
    await gross.fill("290,40");
    assert.equal(await dialog.getByRole("checkbox", { name: "Devis en attente" }).count(), 0);
    await save(() => submit("Ajouter la variante"));
    assert.equal(await radio("Banquette en lin").isChecked(), false);
    assert.equal(await radio(title).isChecked(), true);

    await button("Nouveau devis").click();
    await page.waitForURL((url) => url.pathname.startsWith("/app/quotes/") && url.pathname !== "/app/quotes/2");
    await page.setViewportSize({ width: 390, height: 844 });
    await add.click();
    await name.fill("Meuble sur mesure");
    await gross.fill("1210");
    assert.equal(await net.inputValue(), "1000,00");
    assert.equal(await shipping.isChecked(), false);
    await submit("Ajouter le produit");
    await dialog.waitFor({ state: "hidden" });
    await add.and(page.locator(":focus")).waitFor();
    await ouvrirPieces(page);
    await button("Meuble sur mesure").waitFor();
  } finally { await page.close(); }
}
