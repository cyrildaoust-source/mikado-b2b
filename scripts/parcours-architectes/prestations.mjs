import assert from "node:assert/strict";
import { ouvrir } from "./ouvrir.mjs";

export default async function prestations(browser, base) {
  const page = await ouvrir(browser, base, "/app/quotes/2");
  const dialog = page.getByRole("dialog");
  const row = page.locator(".optional-row").filter({ hasText: "Pose de luminaires" });
  const net = dialog.getByLabel("Prix hors TVA");
  const gross = dialog.getByLabel("Prix TVAc");
  const cost = dialog.getByLabel(/Coût interne/);
  const save = async (action) => {
    await Promise.all([
      page.waitForResponse((response) =>
        response.request().method() === "POST" && response.ok() &&
        new URLSearchParams(response.request().postData()).get("intent") === "save"),
      action(),
    ]);
    await page.getByText(/^Enregistré le/).first().waitFor();
    await page.reload({ waitUntil: "networkidle" });
  };

  try {
    await page.getByRole("button", { name: "Ajouter une prestation" }).first().click();
    await dialog.getByLabel("Désignation").fill("Pose de luminaires");
    assert.equal(await dialog.getByRole("checkbox", { name: "Article à livrer" }).isChecked(), false);
    await net.pressSequentially("a19.955e-");
    assert.equal(await net.inputValue(), "19.95");
    assert.equal(await gross.inputValue(), "24,14");
    await gross.fill("");
    assert.equal(await net.inputValue(), "");
    await gross.fill("121,03");
    assert.equal(await net.inputValue(), "100,02");
    await net.focus();
    await cost.fill("67,89");
    await dialog.getByLabel("Description").fill("Pose et réglage");
    await dialog.getByRole("checkbox", { name: "Inclure dans le total" }).click();
    await save(() => dialog.getByRole("button", { name: "Ajouter la prestation" }).click());

    await row.getByRole("button", { name: /Modifier la prestation/ }).click();
    assert.equal(await gross.inputValue(), "121,03");
    assert.equal(await cost.inputValue(), "67,89");
    assert.equal(await dialog.getByLabel("Description").inputValue(), "Pose et réglage");
    await dialog.getByRole("button", { name: "Annuler" }).click();
    await dialog.waitFor({ state: "hidden" });

    for (const width of [1440, 900, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      const mode = await row.getByRole("combobox").boundingBox();
      const qty = await row.getByRole("spinbutton").boundingBox();
      assert.ok(mode.x + mode.width <= qty.x || mode.y + mode.height <= qty.y, "Le mode masque la quantité");
    }

    const inline = row.getByLabel("Prix TVAc");
    await inline.fill("242");
    assert.equal(await row.getByLabel("Prix hors TVA").inputValue(), "200,00");
    await save(() => inline.press("Enter"));
    assert.equal(await inline.inputValue(), "242,00");
    assert.equal(await row.getByLabel("Prix hors TVA").inputValue(), "200,00");
  } finally { await page.close(); }
}
