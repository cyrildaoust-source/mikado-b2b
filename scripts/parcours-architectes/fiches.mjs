import assert from "node:assert/strict";
import sharp from "sharp";
import { verifierClic, verifierContour } from "../contour-devis.mjs";
import { ouvrirGalerie } from "../interface/pieces.mjs";
import { ouvrir, ouvrirPieces } from "./ouvrir.mjs";

export default async function fiches(browser, base) {
  const page = await ouvrir(browser, base, "/app/quotes/2");
  const dialog = page.getByRole("dialog");
  const field = (name) => dialog.locator(`[name="${name}"]`);
  const click = (name) => dialog.getByRole("button", { name, exact: true }).click();
  const add = () => page.getByRole("button", { name: "Ajouter un produit hors catalogue" }).click();
  const text = async () => (await dialog.innerText()).replace(/[\u00a0\u202f]/g, " ");

  const checkVat = async () => {
    assert.equal(await dialog.getByText("TVA 21 %", { exact: true }).count(), 1);
    assert.equal(await dialog.getByRole("button", { name: /TVA|Vérifier le taux/ }).count(), 0);
    assert.doesNotMatch(await dialog.textContent(), /\b6\s*%|Vérifier le taux|autoliquidation|SPF Finances/);
  };

  const fits = async () => {
    assert.ok(await dialog.evaluate((el) => [el, el.querySelector(".modal-scroll"), el.querySelector("form")].every((box) =>
      box.scrollWidth <= box.clientWidth + 1)), "La fiche dépasse en largeur");
    await dialog.evaluate((el) => Promise.allSettled(el.getAnimations().map((a) => a.finished)));
    const box = await dialog.locator("footer").boundingBox();
    assert.ok(box.y >= 0 && box.y + box.height <= page.viewportSize().height, `Actions hors écran à ${page.viewportSize().width} px : ${JSON.stringify(box)}`);
  };

  const save = async (label) => {
    await Promise.all([
      page.waitForResponse((response) =>
        response.request().method() === "POST" && response.ok() &&
        new URLSearchParams(response.request().postData()).get("intent") === "save"),
      click(label),
    ]);
    await page.getByText(/^Enregistré le/).first().waitFor();
    await page.reload({ waitUntil: "networkidle" });
    await ouvrirPieces(page);
  };

  try {
    await add();
    const room = field("room");
    for (const [width, height] of [[320, 568], [390, 844], [1440, 900]]) {
      await page.setViewportSize({ width, height });
      await room.click();
      await dialog.locator("select[name=room]:open").waitFor();
      const metrics = await room.evaluate((select) => {
        const bounds = select.getBoundingClientRect();
        const style = getComputedStyle(select);
        const option = select.selectedOptions[0];
        const row = option.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(option);
        const text = range.getBoundingClientRect();
        return {
          align: style.textAlign, left: style.paddingLeft, right: style.paddingRight,
          dx: text.left + text.width / 2 - (bounds.left + bounds.width / 2),
          dy: text.top + text.height / 2 - (row.top + row.height / 2),
          fits: row.left >= bounds.left && row.right <= bounds.right && row.width > 0,
        };
      });
      assert.equal(metrics.align, "center");
      assert.equal(metrics.left, metrics.right);
      assert.ok(metrics.fits && Math.abs(metrics.dx) <= 1 && Math.abs(metrics.dy) <= 1,
        `« À répartir » mal centré à ${width} px : ${JSON.stringify(metrics)}`);
      await page.keyboard.press("Escape");
      await dialog.locator("select[name=room]:not(:open)").waitFor();
      assert.ok(await dialog.isVisible(), "Échap doit refermer la liste sans quitter le formulaire");
      await room.selectOption({ index: 1 });
      assert.ok(await room.evaluate((el) => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1),
        "Le nom de la pièce déborde du champ fermé");
      await room.selectOption("");
    }
    await field("preset").selectOption("paint");
    assert.equal(await field("saleUnit").inputValue(), "m2");
    assert.equal(await field("materialUnit").inputValue(), "l");
    assert.equal(await field("net").inputValue(), "");
    await field("name").fill("Peinture des murs du salon");
    await field("area").fill("25");
    await field("net").fill("20");
    await field("materialQty").fill("5");
    await click("Ajouter le produit");
    assert.equal(await field("materialCost").getAttribute("aria-invalid"), "true");
    await field("materialCost").fill("18");
    await field("hours").fill("6");
    await field("hourlyCost").fill("35");
    assert.match(await text(), /Marge estimée\s+200,00 €/);
    await checkVat();
    assert.match(await text(), /605,00 € TVAc/);
    await page.setViewportSize({ width: 320, height: 568 });
    await fits();
    await page.setViewportSize({ width: 1440, height: 900 });
    await field("hours").fill("7,5");
    assert.match(await text(), /Marge estimée\s+147,50 €/);
    assert.match(await text(), /500,00 € HTVA/);
    await click("Modifier la fiche");
    await field("reference").fill("Sauge · VS 12");
    await field("delivery").selectOption("included");
    await dialog.locator('input[type="color"]').fill("#96a58c");
    const png = await sharp({ create: { width: 800, height: 600, channels: 3, background: "#96a58c" } }).png().toBuffer();
    await dialog.locator('input[type="file"]').setInputFiles({ name: "peinture.png", mimeType: "image/png", buffer: png });
    await dialog.getByRole("button", { name: "Retirer la photo" }).waitFor();

    for (const [width, height] of [[320, 568], [390, 844], [1440, 900]]) {
      await page.setViewportSize({ width, height });
      await fits();
    }

    await save("Ajouter le produit");
    const title = page.getByRole("button", { name: "Peinture des murs du salon", exact: true });
    const row = page.locator(".product-row").filter({ has: title });
    assert.match(await row.innerText(), /Sauge · VS 12 · Livraison incluse/);
    assert.match(await row.locator("img").getAttribute("src"), /^data:image\/jpeg;base64,/);
    const bloc = page.locator(".alternative-group").filter({ has: title });
    await bloc.getByRole("combobox", { name: "Affecter à une pièce" }).click();
    await page.getByRole("option").first().click();
    await page.getByText(/^Enregistré le/).first().waitFor();
    const catalogue = page.locator(".alternative-group").filter({
      has: page.getByTitle("Voir la fiche du produit", { exact: true }),
    }).first();
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      for (const fiche of [catalogue, bloc]) {
        await verifierClic(fiche.locator(".drag-row:only-child"), fiche);
        assert.equal(await fiche.evaluate((el) => getComputedStyle(el).borderTopColor),
          "rgba(0, 0, 0, 0)", "Le cadre gris reste visible autour du bleu");
      }
    }
    await ouvrirGalerie(page);
    const card = page.locator(".gallery-entry").filter({ hasText: "Peinture des murs du salon" });
    assert.match(await card.locator("img").getAttribute("src"), /^data:image\/jpeg;base64,/);
    assert.match(await card.innerText(), /Sauge · VS 12/);
    assert.match(await card.locator(".gallery-amount").innerText(), /25 m²/);
    const photo = card.locator(".gallery-photo");
    await photo.hover();
    await verifierContour(photo);
    await ouvrirPieces(page);
    await title.click();
    assert.equal(await field("hours").inputValue(), "7,50");
    assert.equal(await field("delivery").inputValue(), "included");
    await click("Modifier la fiche");
    assert.equal(await dialog.getByRole("checkbox", { name: /Afficher la quantité/ }).isChecked(), false);
    await click("Retirer la photo");
    assert.equal(await dialog.locator('input[type="color"]').inputValue(), "#96a58c");
    assert.match(await dialog.locator('img[alt="Sauge · VS 12"]').getAttribute("src"), /%2396a58c/i);
    await click("Retirer la teinte");
    await field("saleUnit").selectOption("l");
    await field("area").fill("2,5");
    await field("gross").fill("121,03");
    await dialog.getByRole("checkbox", { name: /Afficher la quantité/ }).check();
    await save("Enregistrer");
    assert.equal(await row.locator("img").count(), 0);
    await title.click();
    assert.equal(await field("saleUnit").inputValue(), "l");
    assert.equal(await field("area").inputValue(), "2,50");
    assert.equal(await field("gross").inputValue(), "121,03");
    await checkVat();
    assert.match(await text(), /302,58 € TVAc/);
    await click("Modifier la fiche");
    assert.equal(await dialog.getByRole("checkbox", { name: /Afficher la quantité/ }).isChecked(), true);
    await click("Annuler");
    await add();
    await field("preset").selectOption("plumbing");
    await checkVat();
    await field("net").fill("700");
    await field("subcontract").fill("450");
    assert.match(await text(), /Marge estimée\s+250,00 €/);
    await save("Ajouter le produit");
    await page.getByRole("button", { name: "Plomberie", exact: true }).click();
    assert.equal(await field("subcontract").inputValue(), "450,00");
    await click("Annuler");

    await add();
    await field("room").selectOption({ label: "Salle à manger" });
    await field("preset").selectOption("curtains");
    const contenu = "Tissu en lin, confection sur mesure et pose compris.";
    assert.ok(await field("detail").isVisible());
    assert.equal(await field("detail").inputValue(), "");
    await field("detail").fill(contenu);
    assert.equal(await field("saleUnit").inputValue(), "");
    assert.equal(await field("hours").count(), 0);
    assert.ok(await field("subcontract").isVisible());
    assert.equal(await field("subcontract").inputValue(), "");
    await field("name").fill("Rideaux en lin");
    await field("subcontract").fill("700");
    assert.equal(await field("net").inputValue(), "");
    await field("net").fill("1000");
    assert.match(await text(), /Marge estimée\s+300,00 €/);
    await click("+ Fournitures");
    await click("+ Main-d’œuvre");
    assert.equal(await field("materialUnit").inputValue(), "m");
    await field("materialQty").fill("8");
    await field("materialCost").fill("30");
    await field("hours").fill("2");
    await field("hourlyCost").fill("30");
    await field("subcontract").fill("120");
    assert.match(await text(), /Marge estimée\s+580,00 €/);
    await save("Ajouter le produit");
    const piece = page.locator(".quote-lot").filter({ has: page.getByRole("textbox", { name: "Nom de la pièce Salle à manger" }) });
    await piece.getByRole("button", { name: "Rideaux en lin", exact: true }).click();
    assert.equal(await field("preset").inputValue(), "curtains");
    assert.equal(await field("detail").inputValue(), contenu);
    assert.equal(await field("subcontract").inputValue(), "120,00");
    assert.match(await text(), /Coût total\s+420,00 €/);
    await click("Annuler");

    // Dans le menu de secours, Échap dès la première option ne doit pas effacer la saisie.
    await page.addInitScript(() => {
      const supports = CSS.supports.bind(CSS);
      CSS.supports = (...args) => args[0] === "appearance" && args[1] === "base-select" ? false : supports(...args);
    });
    await page.reload({ waitUntil: "networkidle" });
    await add();
    await field("name").fill("Rideaux du salon");
    const picker = dialog.getByRole("combobox", { name: "Pièce", exact: true });
    await picker.and(page.locator("button")).press("Enter");
    await page.getByRole("option").first().waitFor();
    await page.keyboard.press("Escape");
    await picker.and(page.locator(":focus")).waitFor();
    assert.equal(await field("name").inputValue(), "Rideaux du salon");
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
  } finally {
    await page.close();
  }
}
