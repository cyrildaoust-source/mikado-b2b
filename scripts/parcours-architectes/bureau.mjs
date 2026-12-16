import assert from "node:assert/strict";
import { ouvrir } from "./ouvrir.mjs";

async function formeJuridique(page) {
  const champ = page.getByRole("combobox", { name: "Forme juridique" });
  const liste = page.getByRole("listbox");
  const position = () => page.evaluate(() => window.scrollY);
  const initiale = await position();

  // La liste ouverte rend le bouton inerte. Échap lui rend le focus.
  await champ.tap();
  await liste.waitFor();
  assert.equal(await position(), initiale);
  await page.keyboard.press("Escape");
  await liste.waitFor({ state: "detached" });
  await champ.and(page.locator(":focus")).waitFor();
  assert.equal(await position(), initiale);

  for (const [name, valeur] of [[/^Indépendant/, "PP"], [/^SRL/, "SRL"]]) {
    await champ.tap();
    await liste.getByRole("option", { name }).tap();
    await liste.waitFor({ state: "detached" });
    assert.equal(await champ.evaluate((e) => new FormData(e.form).get("legalForm")), valeur);
    assert.equal(await position(), initiale);
  }
}

async function erreurDepuisPaiement(page) {
  const email = page.getByRole("textbox", { name: /E-mail/ });
  await email.fill("incomplet");
  await page.getByRole("tab", { name: "Paiement" }).click();
  await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
  await page.getByRole("tab", { name: "Identité", selected: true }).waitFor();
  await page.getByRole("alert").filter({ hasText: /e-mail incomplète/ }).waitFor();
  const verifier = () => page.waitForFunction(() => {
    const champ = document.activeElement;
    if (champ?.name !== "email") return false;
    const alerte = document.getElementById(champ.getAttribute("aria-describedby"));
    if (!alerte) return false;
    const barre = document.querySelector(".cabinet-savebar").getBoundingClientRect();
    return [champ, alerte].every((el) => {
      const r = el.getBoundingClientRect();
      const x = r.left + r.width / 2;
      return r.top >= 0 && r.bottom <= Math.min(innerHeight, barre.top)
        && el.contains(document.elementFromPoint(x, r.top + 1))
        && el.contains(document.elementFromPoint(x, r.bottom - 1));
    });
  });
  await verifier();
  // Réduction de la hauteur utile quand le clavier s'ouvre après le focus.
  const format = page.viewportSize();
  if (format.width <= 820) {
    await page.setViewportSize({ width: format.width, height: 240 });
    await verifier();
    await page.setViewportSize(format);
    await verifier();
  }
}

export default async function (browser, base) {
  for (const [width, height] of [[375, 780], [568, 320], [820, 1180], [1920, 1080]]) {
    const page = await ouvrir(browser, base, "/app/cabinet", { width, height });
    try {
      if (width === 375) await formeJuridique(page);
      await erreurDepuisPaiement(page);
    } finally {
      await page.close();
    }
  }
  const page = await ouvrir(browser, base, "/app/cabinet", { width: 390, height: 844 });
  try {
    const email = page.getByRole("textbox", { name: /E-mail/ });
    const site = page.getByRole("textbox", { name: /Site web/ });
    const code = page.getByRole("textbox", { name: "Code postal" });
    const city = page.getByRole("textbox", { name: "Commune" });
    const save = page.getByRole("button", { name: "Enregistrer", exact: true });
    const bar = page.getByRole("region", { name: "Enregistrer" });

    await erreurDepuisPaiement(page);
    await email.fill("bureau@example.invalid");

    // Retenir la réponse postale jusqu'au contrôle du bouton.
    const [target, expected] = await code.inputValue() === "1180" ? ["1050", "Ixelles"] : ["1180", "Uccle"];
    for (const [cp, commune] of [["1000", "Bruxelles"], [target, expected]]) {
      if (await code.inputValue() === cp) continue;
      const lookup = Promise.withResolvers();
      await page.route(base + "/app/code-postal?cp=" + cp,
        (r) => lookup.promise.then(() => r.continue()), { times: 1 });
      try {
        await code.fill(cp);
        await page.getByRole("button", { name: "Vérification…" }).waitFor();
        assert.equal(await bar.getByRole("button").isDisabled(), true);
        assert.equal(await city.inputValue(), "");
        assert.equal(await city.getAttribute("placeholder"), "Vérification…");
      } finally {
        lookup.resolve();
      }
      await save.waitFor();
      assert.equal(await city.inputValue(), commune);
    }

    const post = Promise.withResolvers();
    await page.route(base + "/app/cabinet.data", (r) => post.promise.then(() => r.continue()), { times: 1 });
    await save.click();
    await page.getByRole("button", { name: "Enregistrement…" }).waitFor();
    assert.equal(await site.isEditable(), false);
    post.resolve();
    await bar.waitFor({ state: "hidden" });
    await page.reload({ waitUntil: "networkidle" });
    assert.equal(await email.inputValue(), "bureau@example.invalid");
    assert.equal(await code.inputValue(), target);
    assert.equal(await city.inputValue(), expected);

    const next = await site.inputValue() === "https://bureau.example.invalid" ?
      "https://atelier.example.invalid" : "https://bureau.example.invalid";
    await site.fill(next);
    await page.getByRole("link", { name: "Ma pratique" }).click();
    await page.getByRole("alertdialog", { name: /Quitter sans enregistrer/ }).getByRole("button", { name: "Annuler" }).click();
    assert.equal(await site.inputValue(), next);
    await save.click();
    await bar.waitFor({ state: "hidden" });
    await page.reload({ waitUntil: "networkidle" });
    assert.equal(await site.inputValue(), next);
  } finally {
    await page.close();
  }
}
