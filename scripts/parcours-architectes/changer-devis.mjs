import assert from "node:assert/strict";
import { ouvrir } from "./ouvrir.mjs";

export default async function changerDevis(browser, base) {
  const page = await ouvrir(browser, base, "/app/catalogue?devis=3", { width: 390, height: 844 });
  const warnings = [];
  page.on("console", (msg) => {
    if (/flushSync was called from inside/i.test(msg.text())) warnings.push(msg.text());
  });
  const dialog = page.getByRole("dialog");
  const picker = dialog.locator('.finish-quote [data-field="quote"]');
  const rooms = dialog.locator(".room-options");
  const add = dialog.getByRole("button", { name: "Ajouter au devis", exact: true });
  const choose = async (id) => {
    await picker.click();
    await page.locator(`[role="option"][data-value="${id}"]`).click();
  };
  const open = async () => {
    await page.locator(".catalogue-add-form .catalogue-add").first().click();
    await picker.waitFor();
  };
  try {
    const total = await page.locator(".dock-total").innerText();
    await open();
    await rooms.locator("label").last().click();
    await choose(2);
    await rooms.waitFor();
    await dialog.getByRole("button", { name: "Fermer", exact: true }).click();
    await dialog.waitFor({ state: "hidden" });
    assert.equal(new URL(page.url()).searchParams.get("devis"), "3");

    await open();
    await dialog.getByText("Tissu catégorie 2", { exact: true }).first().click();
    await dialog.locator(".card-quantity button").last().click();
    await rooms.locator("label").last().click();
    // Une erreur de chargement ne doit jamais provoquer un ajout à l’ancien devis.
    await page.route("**/app/catalog?kind=quote-rooms&devis=2", (r) => r.fulfill({ status: 404 }), { times: 1 });
    await choose(2);
    const retry = dialog.getByRole("button", { name: "Réessayer" });
    await retry.waitFor();
    assert.equal(await add.isDisabled(), true);
    await retry.click();
    await rooms.waitFor();
    assert.equal(await rooms.locator("label").count(), 3);
    assert.ok(await rooms.getByRole("checkbox", { name: "À répartir" }).isChecked());
    assert.equal(await dialog.locator(".card-quantity output").innerText(), "2");
    assert.equal(await dialog.locator(".product-option legend strong").first().innerText(), "Tissu catégorie 2");
    await rooms.locator("label").last().click();

    const post = () => page.waitForRequest((req) => req.method() === "POST" && req.url().includes("/catalogue/"));
    const [request] = await Promise.all([post(), add.click()]);
    const form = new URLSearchParams(request.postData());
    assert.equal(form.get("quote"), "2");
    assert.equal(form.get("qty"), "2");
    assert.equal(form.getAll("roomId").length, 1);
    await page.waitForURL((url) => url.searchParams.get("devis") === "2");
    await page.locator('.catalogue-add-form input[name="quote"][value="2"]').first().waitFor({ state: "attached" });
    const [undo] = await Promise.all([post(), page.locator("[data-sonner-toast] [data-action]").click()]);
    assert.equal(new URLSearchParams(undo.postData()).get("quote"), "2");
    await page.getByText("Ajout annulé.", { exact: true }).waitFor();
    await page.goto(base + "/app/catalogue?devis=3", { waitUntil: "networkidle" });
    assert.equal(await page.locator(".dock-total").innerText(), total);
    assert.deepEqual(warnings, []);
  } finally {
    await page.close();
  }
}
