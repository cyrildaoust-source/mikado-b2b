import assert from "node:assert/strict";
import { ouvrir, ouvrirPieces } from "./ouvrir.mjs";

export default async function devisEnAttente(browser, base) {
  const page = await ouvrir(browser, base, "/app/quotes/2");
  const dialog = page.getByRole("dialog");
  const button = (name) => page.getByRole("button", { name, exact: true });
  const field = (name) => dialog.locator(`[name="${name}"]`);
  const waiting = dialog.getByRole("checkbox", { name: "Devis en attente" });
  const name = "Radiateurs sur mesure";
  const row = page.locator(".product-row").filter({ has: button(name) });
  const save = async (label) => {
    await Promise.all([
      page.waitForResponse((response) =>
        response.request().method() === "POST" && response.ok() &&
        new URLSearchParams(response.request().postData()).get("intent") === "save"),
      dialog.getByRole("button", { name: label, exact: true }).click(),
    ]);
    await page.getByText(/^Enregistré le/).first().waitFor();
    await page.reload({ waitUntil: "networkidle" });
    await ouvrirPieces(page);
  };
  try {
    await page.getByRole("button", { name: "Ajouter un produit hors catalogue" }).click();
    await field("name").fill(name);
    await field("reference").fill("R-17");
    await field("net").fill("1");
    await field("cost").fill("300");
    assert.equal(await waiting.isChecked(), false);
    await waiting.check();
    assert.equal(await field("net").count(), 0);
    assert.equal(await field("gross").count(), 0);
    assert.match(await dialog.innerText(), /Marge estimée\s+—/);
    await page.setViewportSize({ width: 320, height: 568 });
    assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    await page.setViewportSize({ width: 1440, height: 900 });
    await save("Ajouter le produit");
    const badge = row.getByRole("button", { name: /Devis en attente/ });
    await badge.waitFor();
    await page.setViewportSize({ width: 320, height: 740 });
    await row.getByText("R-17", { exact: true }).waitFor();
    assert.ok(await row.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    await page.setViewportSize({ width: 1440, height: 900 });
    assert.match(await row.innerText(), /R-17/);
    assert.doesNotMatch(await row.innerText(), /€/);
    await button("Autres actions pour " + name).click();
    assert.equal(await page.getByRole("menuitem", { name: /variante|option|lot/i }).count(), 0);
    await page.keyboard.press("Escape");
    await button("Partager").click();
    await page.getByText("Renseignez le prix des lignes en attente avant de continuer.").first().waitFor();

    await badge.click();
    assert.equal(await waiting.isChecked(), true);
    assert.equal(await field("cost").inputValue(), "300,00");
    await waiting.uncheck();
    assert.equal(await field("net").inputValue(), "");
    await dialog.getByRole("button", { name: "Enregistrer" }).click();
    assert.equal(await field("net").getAttribute("aria-invalid"), "true");
    await field("net").fill("500");
    assert.match(await dialog.innerText(), /605,00\s€ TVAC/);
    assert.match(await dialog.innerText(), /Marge estimée\s+200,00\s€/);
    await save("Enregistrer");
    await row.getByLabel("Prix " + name).waitFor();
    assert.equal(await badge.count(), 0);
    assert.match(await row.innerText(), /R-17/);
    await button("Partager").click();
    await button("Figer la R1").waitFor();
    assert.ok(await button("Figer la R1").isEnabled());
  } finally { await page.close(); }
}
