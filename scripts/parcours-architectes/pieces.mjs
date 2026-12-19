import assert from "node:assert/strict";
import { basculerPieces, ouvrirGalerie } from "../interface/pieces.mjs";
import { ouvrir, ouvrirPieces } from "./ouvrir.mjs";

export default async function (browser, base) {
  const page = await ouvrir(browser, base, "/app/quotes/3");
  const bouton = (name) => page.getByRole("button", { name, exact: true });
  const enregistré = () => page.getByText(/^Enregistré le /).waitFor();
  const pièces = async () => {
    await ouvrirPieces(page);
    return page.getByRole("textbox", { name: /^Nom de la pièce / })
      .evaluateAll((champs) => champs.map((c) => c.value));
  };
  const lignes = () => page.getByRole("button", { name: /^Autres actions pour / })
    .evaluateAll((menus) => menus.map((m) => m.getAttribute("aria-label")));
  const volets = page.locator(".room-fold");
  const vérifierPièces = async (ouvertes) => {
    await volets.first().waitFor();
    const état = await volets.evaluateAll((boutons) => boutons.map((b) => b.getAttribute("aria-expanded")));
    assert.deepEqual(état, ouvertes.map(String));
    assert.equal(await page.locator(".quote-lot:has(.alternative-group:visible)").count(), ouvertes.filter(Boolean).length);
    const toutes = ouvertes.every(Boolean);
    const bascule = page.locator(".rooms-fold");
    assert.equal(await bascule.getAttribute("aria-expanded"), String(toutes));
    assert.equal(await bascule.innerText(), toutes ? "Tout replier" : "Tout déplier");
    assert.equal(await page.locator(".product-view-list").count(), 0);
  };
  try {
    await vérifierPièces([false, false, false]);
    assert.equal(await page.locator(".project-views").count(), 0);
    assert.equal(await page.locator(".devis-sommaire").getByRole("button", { name: /Galerie/ }).count(), 0);
    await volets.first().press("Enter");
    await vérifierPièces([true, false, false]);
    const total = page.locator(".devis-sommaire-total");
    const montant = await total.innerText();
    await ouvrirGalerie(page);
    assert.equal(await total.innerText(), montant);
    // Passer au filtre dans la même trame, avant le focus différé sur la pièce.
    const filtre = page.locator(".room-current");
    const gardeLeFocus = await filtre.evaluate(async (bouton) => {
      const pièce = document.querySelector(".room-tile");
      pièce.focus();
      pièce.click();
      bouton.focus();
      await new Promise(requestAnimationFrame);
      return document.activeElement === bouton;
    });
    assert.ok(gardeLeFocus, "La pièce ne doit pas reprendre le focus au filtre");
    await bouton("Retour à la liste").click();
    await vérifierPièces([true, false, false]);
    await bouton("Tout déplier").click();
    await vérifierPièces([true, true, true]);
    await bouton("Tout replier").click();
    await vérifierPièces([false, false, false]);

    // Tester aussi les seuils où les commandes d'ajout changent de ligne.
    const vérifierBarre = async (width) => {
      await page.setViewportSize({ width, height: 900 });
      await basculerPieces(page.locator(".rooms-fold"), true);
      await basculerPieces(page.locator(".rooms-fold"), false);
    };
    for (const width of [300, 320, 390, 699, 700, 701, 820, 1000, 1001, 1440]) await vérifierBarre(width);
    await bouton("Ajouter des produits").click();
    const panneau = page.locator(".catalogue-pane.open");
    await panneau.waitFor();
    for (const width of [1024, 1180, 1280, 1440]) await vérifierBarre(width);
    await panneau.locator(".pane-close").click();
    await panneau.waitFor({ state: "hidden" });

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
    await vérifierPièces([false, false, false]);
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
    await vérifierPièces([false, false, false]);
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
    await page.locator(".room-tile[aria-pressed=true]").getByText("Bureau", { exact: true }).waitFor();
    assert.equal(await volets.count(), 3, "Une pièce vide n’a rien à replier");
    await bouton("Ajouter des produits").click();
    const cible = page.getByRole("combobox", { name: "Ajouter dans" });
    await cible.getByText("Bureau", { exact: true }).waitFor();
    await cible.press("Enter");
    await page.getByRole("option", { name: "Bureau", selected: true }).waitFor();
    await page.keyboard.press("Escape");
    await bouton("Retirer la pièce").click();
    await cible.getByText("Choisir à l’ajout", { exact: true }).waitFor();
    await cible.press("Enter");
    await page.getByRole("option", { name: "Choisir à l’ajout", selected: true }).waitFor();
    assert.equal(await page.getByRole("option", { name: "Bureau", exact: true }).count(), 0);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: /^Ajouter .*Holly Heart/ }).click();
    const choix = page.locator(".room-allocation");
    await choix.getByRole("checkbox", { name: "À répartir", checked: true }).waitFor();
    await choix.getByRole("checkbox", { name: ordre.at(-1) }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Ajouter au devis" }).click();
    await ouvrirPieces(page);
    await page.getByLabel(/^Autres actions pour .*Holly Heart/).waitFor();
    await enregistré();
    await page.reload({ waitUntil: "networkidle" });
    assert.deepEqual(await pièces(), ordre);
    assert.match((await lignes()).at(-1), /Holly Heart/);
  } finally {
    await page.close();
  }
}
