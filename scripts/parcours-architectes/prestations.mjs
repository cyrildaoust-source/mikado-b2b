import assert from "node:assert/strict";
import { ouvrir } from "./ouvrir.mjs";

async function premiereOuverture(page) {
  const ajouter = page.getByRole("button", { name: "Ajouter une prestation" }).first();
  const module = "**/ManualLineDialog-*.js*";
  const attente = Promise.withResolvers();
  await page.route(module, (r) => attente.promise.then(() => r.continue()), { times: 1 });
  // Détecter aussi une fenêtre qui disparaîtrait entre deux vérifications.
  const surveiller = await page.evaluateHandle(() => {
    let apparition = false;
    const observer = new MutationObserver(() => {
      if (document.querySelector('dialog[open], [role="dialog"], [data-slot="dialog-overlay"]')) apparition = true;
    });
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["open"] });
    return (fin) => {
      if (fin) observer.disconnect();
      return apparition;
    };
  });
  try {
    const avant = await ajouter.boundingBox();
    await Promise.all([page.waitForRequest(module), ajouter.click()]);
    await ajouter.getByText("Chargement…").waitFor();
    const apres = await ajouter.boundingBox();
    assert.equal(apres.width, avant.width);
    assert.equal(apres.height, avant.height);
    assert.equal(await surveiller.evaluate((bilan) => bilan(false)), false, "Une fenêtre ou un voile précède le formulaire");
    await page.keyboard.press("Escape");
    const reponse = page.waitForResponse(module);
    attente.resolve();
    await (await reponse).finished();
    await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
    assert.equal(await surveiller.evaluate((bilan) => bilan(true)), false, "Le formulaire s’ouvre malgré Échap");
  } finally {
    attente.resolve();
    await surveiller.dispose();
  }

  await ajouter.press("Enter");
  const formulaire = page.getByRole("dialog", { name: "Ajouter une prestation" });
  await formulaire.getByLabel("Désignation").and(page.locator(":focus")).waitFor();
}

export default async function prestations(browser, base) {
  const page = await ouvrir(browser, base, "/app/quotes/2");
  const dialog = page.getByRole("dialog");
  const row = page.locator(".optional-row").filter({ hasText: "Pose de luminaires" });
  const net = dialog.getByLabel("Prix hors TVA");
  const gross = dialog.getByLabel("Prix TVAc");
  const cost = dialog.getByLabel(/Coût interne/);
  const inclure = dialog.getByRole("checkbox", { name: "Inclure dans le total" });
  const livraison = dialog.getByRole("checkbox", { name: "Article à livrer" });
  const ouvrirFiche = async () => {
    const modifier = dialog.getByRole("button", { name: "Modifier la fiche" });
    if (await modifier.isVisible()) await modifier.click();
  };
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
    await premiereOuverture(page);
    assert.equal(await dialog.locator('[name="room"], [name="preset"]').count(), 0);
    await dialog.getByLabel("Désignation").fill("Pose de luminaires");
    assert.equal(await inclure.isChecked(), false);
    await ouvrirFiche();
    assert.equal(await livraison.isChecked(), false);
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
    await inclure.click();
    await save(() => dialog.getByRole("button", { name: "Ajouter la prestation" }).click());

    await row.getByRole("button", { name: /Modifier la prestation/ }).click();
    assert.equal(await gross.inputValue(), "121,03");
    assert.equal(await cost.inputValue(), "67,89");
    assert.equal(await inclure.isChecked(), true);
    await ouvrirFiche();
    assert.equal(await livraison.isChecked(), false);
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
    await page.getByRole("button", { name: "Nouveau devis", exact: true }).click();
    await page.locator(".draft-actions").waitFor();
    const trigger = page.getByRole("button", { name: "Ajouter une prestation", exact: true });
    await trigger.press("Enter");
    await dialog.getByLabel("Désignation").fill("Coordination");
    await net.fill("150");
    await dialog.getByRole("button", { name: "Ajouter la prestation", exact: true }).press("Enter");
    await trigger.and(page.locator(":focus")).waitFor();
    await page.keyboard.press("Tab");
    await page.getByRole("checkbox", { name: "Inclure Coordination" }).and(page.locator(":focus")).waitFor();
  } finally { await page.close(); }
}
