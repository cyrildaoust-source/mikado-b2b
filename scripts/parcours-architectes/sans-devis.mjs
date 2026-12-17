import assert from "node:assert/strict";
import { ouvrir } from "./ouvrir.mjs";

export default async function sansDevis(browser, base) {
  const page = await ouvrir(browser, base, "/app/catalogue", { width: 390, height: 844 });
  const cards = page.locator(".catalogue-card");
  const add = page.locator(".catalogue-add-form").first();
  const dialog = page.getByRole("dialog");
  const post = () => page.waitForRequest((req) => req.method() === "POST" && req.url().includes("/catalogue/"));
  const choose = async (control, id) => {
    await control.click();
    await page.locator(`[role=option][data-value="${id}"]`).click();
  };
  const neutral = async () => {
    await page.locator(".dock-open").waitFor({ state: "detached" });
    assert.equal(await add.locator("[name=quote]").inputValue(), "aucun");
    assert.equal(await add.locator(".catalogue-add").isEnabled(), true);
  };
  try {
    await neutral();
    const more = page.getByRole("button", { name: "Voir plus", exact: true });
    await more.scrollIntoViewIfNeeded();
    await page.waitForLoadState("networkidle");
    assert.equal(await cards.count(), 8);
    await more.tap();
    await cards.nth(8).waitFor();
    await add.locator(".card-quantity button").last().tap();
    const picker = dialog.locator(".finish-quote [data-field=quote]");
    const confirm = dialog.getByRole("button", { name: "Ajouter au devis", exact: true });
    await add.locator(".catalogue-add").tap();
    await picker.waitFor();
    assert.equal(await dialog.locator(".card-quantity output").innerText(), "2");
    assert.ok(await confirm.isDisabled());
    assert.equal(await dialog.locator(".room-options").count(), 0, "Pièces présentées avant le choix du devis");
    await choose(picker, 2);
    await dialog.locator(".room-options").waitFor();
    await dialog.getByRole("button", { name: "Fermer", exact: true }).tap();
    await dialog.waitFor({ state: "hidden" });
    await neutral();
    await add.locator(".catalogue-add").tap();
    await choose(picker, 2);
    await dialog.locator(".room-options label").last().tap();
    const [request] = await Promise.all([post(), confirm.tap()]);
    const form = new URLSearchParams(request.postData());
    assert.equal(form.get("quote"), "2");
    assert.equal(form.get("qty"), "2");
    assert.equal(form.getAll("roomId").length, 1);
    await page.locator('.dock-open[href="/app/quotes/2"]').waitFor();
    await cards.nth(8).waitFor();
    await page.locator(".dock-pick-quote > button").tap();
    await page.getByRole("menuitem", { name: "Ne plus ajouter à ce devis" }).tap();
    await page.waitForURL((u) => u.searchParams.get("devis") === "aucun");
    await neutral();

    const product = page.locator(".catalogue-card:not(.is-group)").first();
    await product.tap();
    const selection = page.locator(".detail-selection");
    await selection.locator(".save-product").waitFor();
    assert.equal(await selection.locator(".choice-list").count(), 0, "Double liste de favoris");
    await selection.getByRole("button", { name: "Enregistrer", exact: true }).tap();
    await selection.locator('.save-product[aria-pressed=true]').waitFor();
    await page.locator(".product-add summary").tap();
    await page.locator(".product-add [data-field=quote]").waitFor();
    assert.equal(await page.locator(".product-add input[name=quote]").inputValue(), "");
    assert.ok(await page.locator(".product-add-row > button").isDisabled());
    await choose(page.locator(".product-add [data-field=quote]"), 3);
    await page.locator(".product-add-row > button").tap();
    await page.waitForURL((u) => u.searchParams.get("devis") === "3");
    await page.locator(".product-add [name=quote][value='3']").waitFor({ state: "attached" });
    await page.goBack();
    await page.locator('.dock-open[href="/app/quotes/3"]').waitFor();
    await page.locator(".choice-list").filter({ hasText: /Favoris.*1/ }).waitFor();
    await cards.nth(8).waitFor();
    await page.goto(base + "/app/catalogue", { waitUntil: "networkidle" });
    await neutral();
    await add.locator(".catalogue-add").tap();
    await choose(picker, "new");
    const [creation] = await Promise.all([post(), dialog.getByRole("button", { name: "Créer le devis" }).tap()]);
    assert.equal(new URLSearchParams(creation.postData()).get("quote"), "new");
    await page.locator('.dock-open[href="/app/quotes/4"]').waitFor();
  } finally {
    await page.close();
  }
}
