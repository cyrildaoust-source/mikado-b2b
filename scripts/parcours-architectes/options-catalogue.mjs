import assert from "node:assert/strict";
import { verifierContour } from "../contour-devis.mjs";
import { ouvrir, ouvrirPieces } from "./ouvrir.mjs";

async function deposer(page, carte, cible) {
  const dataTransfer = await page.evaluateHandle(() => new DataTransfer());

  try {
    await carte.evaluate((el) => el.closest(".catalogue-item").scrollIntoView({ block: "center", behavior: "instant" }));
    const flottant = page.locator(".drag-preview");
    await carte.dispatchEvent("dragstart", { dataTransfer, clientX: 24, clientY: 28 });
    await cible.waitFor();
    await verifierContour(flottant);
    const origine = await flottant.boundingBox();
    await verifierContour(page.locator(".catalogue-item.is-dragging"));
    await cible.dispatchEvent("dragover", { dataTransfer, clientX: 124, clientY: 148 });
    assert.deepEqual(await flottant.boundingBox(), { ...origine, x: origine.x + 100, y: origine.y + 120 });
    await verifierContour(flottant);
    await verifierContour(cible);
    await cible.dispatchEvent("drop", { dataTransfer });
    await flottant.waitFor({ state: "detached" });
    await carte.dispatchEvent("dragend", { dataTransfer });
  } finally {
    await dataTransfer.dispose();
  }
}

export default async function optionsCatalogue(browser, base) {
  const page = await ouvrir(browser, base, "/app/catalogue?devis=2");

  try {
    const total = await page.locator(".dock-total").innerText();
    await deposer(page, page.locator(".catalogue-card:not(.is-group)").first(), page.locator(".drop-panel.open .drop-option"));
    const dialog = page.getByRole("dialog");
    const ajouter = dialog.getByRole("button", { name: "Ajouter en option" });
    await dialog.locator(".finish-choice").waitFor();
    assert.ok(await ajouter.isDisabled(), "Une option doit être associée à un produit");
    await dialog.getByRole("combobox", { name: "Option de" }).click();
    const table = page.getByRole("option", { name: /^Table/ }).first();
    const id = await table.getAttribute("data-value");
    assert.ok(id);
    await table.click();

    const [post] = await Promise.all([
      page.waitForRequest((r) => r.method() === "POST" && r.url().includes("/catalogue/")),
      ajouter.click(),
    ]);

    assert.equal(new URLSearchParams(post.postData()).get("placement"), `option:${id}`);
    await page.locator("[data-sonner-toast]").getByText(/en option de Table/).waitFor();
    assert.equal(await page.locator(".dock-total").innerText(), total);
    await page.goto(base + "/app/quotes/2", { waitUntil: "networkidle" });
    await ouvrirPieces(page);
    const bloc = page.locator(".alternative-group").filter({ hasText: "Table" }).first();
    assert.equal(await bloc.getByRole("checkbox", { name: /Inclure l’option/ }).isChecked(), false);
    assert.equal(await bloc.getByRole("radio").count(), 0);

    // Dans le volet du devis, un glisser en mode option doit faire comme le bouton +.
    const blocs = page.locator(".alternative-group");
    const autre = blocs.nth(await blocs.first().locator(".option-row").count() ? 1 : 0);
    await autre.getByRole("button", { name: /^Autres actions pour/ }).first().click();
    await page.getByRole("menuitem", { name: "Ajouter une option" }).click();
    const carte = page.locator(".catalogue-pane.open .catalogue-item:not(.is-taken)").first();
    await deposer(page, carte, autre);
    await dialog.getByRole("button", { name: "Ajouter en option" }).click();
    const option = autre.getByRole("checkbox", { name: /Inclure l’option/ });
    await option.waitFor();
    assert.equal(await option.isChecked(), false);
    assert.equal(await autre.getByRole("radio").count(), 0);
  } finally {
    await page.close();
  }
}
