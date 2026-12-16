import assert from "node:assert/strict";
import { ouvrir } from "./ouvrir.mjs";

export default async function (browser, base) {
  const page = await ouvrir(browser, base, "/app/quotes/3");
  const bouton = (name) => page.getByRole("button", { name, exact: true });
  const enregistré = () => page.getByText(/^Enregistré le /).waitFor();
  const pièces = async () => {
    const total = await page.locator(".room-preview").count();
    for (let i = 0; i < total; i++) {
      // Chaque ouverture remplace le bouton par le contenu de la pièce.
      await page.locator(".room-preview").first().press("Enter");
    }
    return page.getByRole("textbox", { name: /^Nom de la pièce / })
      .evaluateAll((champs) => champs.map((c) => c.value));
  };
  const lignes = () => page.getByRole("button", { name: /^Autres actions pour / })
    .evaluateAll((menus) => menus.map((m) => m.getAttribute("aria-label")));
  try {
    const ordre = await pièces();
    assert.equal(ordre.length, 3);
    const [première, deuxième, ...suite] = await lignes();
    const chemin = page.getByRole("navigation", { name: "Fil d'Ariane" });
    const numéro = chemin.locator('[aria-current="page"]');
    const original = await numéro.innerText();
    await bouton("Projet").click();
    await page.getByRole("menuitem", { name: "Dupliquer le devis", exact: true }).click();
    await page.waitForURL((url) => /^\/app\/quotes\/\d+$/.test(url.pathname) && url.pathname !== "/app/quotes/3");
    // L'URL peut déjà être celle de la copie pendant que le menu de l'original est encore affiché.
    await chemin.getByText(original, { exact: true }).waitFor({ state: "detached" });
    assert.notEqual(await numéro.innerText(), original);
    assert.deepEqual(await pièces(), ordre);
    assert.deepEqual(await lignes(), [première, deuxième, ...suite]);

    // Les produits des trois pièces sont entrelacés dans les données de démo.
    await bouton(première).click();
    await page.getByRole("menu", { name: première, exact: true })
      .getByRole("menuitem", { name: "Déplacer", exact: true }).click();
    assert.ok(await bouton("Monter").isDisabled());
    await bouton("Descendre").click();
    await page.getByRole("dialog").getByRole("button", { name: "Fermer" }).click();
    await enregistré();
    await page.reload({ waitUntil: "networkidle" });
    assert.deepEqual(await pièces(), ordre);
    assert.deepEqual(await lignes(), [deuxième, première, ...suite]);

    // Annuler après confirmation de l'enregistrement reprend la nouvelle version.
    await bouton(`Monter la pièce ${ordre[1]}`).click();
    await enregistré();
    assert.equal((await pièces())[0], ordre[1]);
    const avis = page.getByRole("listitem").filter({ hasText: "Modification appliquée." });
    await avis.getByRole("button", { name: "Annuler", exact: true }).click();
    await enregistré();
    await page.reload({ waitUntil: "networkidle" });
    assert.deepEqual(await pièces(), ordre);
    assert.equal(await page.getByText(/Voir les différences/).count(), 0);

    await bouton("Ajouter une pièce").click();
    await page.getByRole("dialog").getByLabel("Nom de la pièce").fill("Bureau");
    await bouton("Créer la pièce").click();
    const cible = page.getByRole("combobox", { name: "Ajouter dans" });
    await cible.getByRole("option", { name: "Bureau", exact: true }).waitFor({ state: "attached" });
    assert.equal(await cible.locator("option:checked").innerText(), "Bureau");
    await bouton("Retirer la pièce").click();
    await cible.getByRole("option", { name: "Bureau", exact: true }).waitFor({ state: "detached" });
    assert.equal(await cible.locator("option:checked").innerText(), ordre.at(-1));
    await page.getByRole("button", { name: /^Ajouter .*Holly Heart/ }).click();
    await page.getByLabel(/^Autres actions pour .*Holly Heart/).waitFor();
    await enregistré();
    await page.reload({ waitUntil: "networkidle" });
    assert.deepEqual(await pièces(), ordre);
    assert.match((await lignes()).at(-1), /Holly Heart/);
  } finally {
    await page.close();
  }
}
