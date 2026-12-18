import assert from "node:assert/strict";
import { ouvrir } from "./ouvrir.mjs";

export default async function triCatalogue(browser, base) {
  const page = await ouvrir(browser, base, "/app/catalogue?famille=Canap%C3%A9s");
  const cartes = page.locator(".catalogue-card");
  const suite = Promise.withResolvers();
  // Retenir le préchargement automatique. Les trois produits attendus sont
  // au-delà des huit premières fiches du catalogue de démonstration.
  await page.route((url) => url.searchParams.has("apres"), async (route) => {
    await suite.promise;
    await route.continue().catch(() => null);
  });
  const premiere = async () => new URL(await cartes.first().getAttribute("href"), base).pathname;
  // L’adresse peut changer avant que React marque l’ancienne grille occupée.
  // Attendre la nouvelle première carte, même si les deux pages ont huit fiches.
  const attendrePremiere = (id) => page.waitForFunction(
    (chemin) => document.querySelector('.catalogue-grid[aria-busy="false"] .catalogue-card')?.pathname === chemin,
    `/app/catalogue/${id}`,
  );

  try {
    assert.deepEqual(await page.pageErrors(), [], "Premier affichage du catalogue");
    await page.locator("a.catalogue-reset:visible").first().click();
    await page.waitForURL((url) => !url.searchParams.has("famille"));
    await cartes.nth(7).waitFor({ state: "attached" });
    assert.equal(await cartes.count(), 8);

    for (const [choix, tri, produit] of [
      ["Prix décroissant", "prix-desc", 223], // Moon XXXL, 18 867 €
      ["Le plus de finitions", "finitions", 221], // Pantop, 8 finitions
      ["Prix croissant", "prix-asc", 213], // Hari, 20 €
    ]) {
      await page.getByRole("menu", { includeHidden: true }).waitFor({ state: "detached" });
      await page.locator('.catalogue-sort button[aria-expanded="false"]').click();
      await page.getByRole("menuitemradio", { name: choix, exact: true }).click();
      await page.waitForURL((url) => url.searchParams.get("tri") === tri);
      await attendrePremiere(produit);
      assert.equal(await cartes.count(), 8, choix);
      assert.equal(await premiere(), `/app/catalogue/${produit}`, choix);
    }

    await page.locator(".filter-disclosure").click();
    const categories = page.locator('.brand-picker:has(input[name="famille"])');
    await categories.locator("summary").click();
    await categories.getByRole("checkbox", { name: /Suspensions/ }).check();
    await page.keyboard.press("Escape");
    await page.waitForURL((url) => url.searchParams.get("famille") === "Suspensions");
    await attendrePremiere(221);
    assert.equal(new URL(page.url()).searchParams.get("tri"), "prix-asc");
    assert.equal(await premiere(), "/app/catalogue/221");
    await page.locator(".catalogue-more").scrollIntoViewIfNeeded();
    suite.resolve();
    await cartes.nth(12).waitFor({ state: "attached" });
    assert.equal(await premiere(), "/app/catalogue/221");
    assert.equal(new URL(await cartes.last().getAttribute("href"), base).pathname, "/app/catalogue/223");

    // La sélection d'une marque en dernier ne doit effacer aucun autre filtre.
    for (const [selecteur, nom, valeur] of [
      [".picker-designer", "designer", "Studio fictif"],
      [".brand-picker:has(input[name=marque])", "marque", "Verpan"],
    ]) {
      const liste = page.locator(selecteur);
      await liste.locator("summary").click();
      await liste.locator(`[role=checkbox][value="${valeur}"]`).check();
      await page.keyboard.press("Escape");
      await page.waitForURL((u) => u.searchParams.get(nom) === valeur);
      await page.locator('.catalogue-grid[aria-busy="false"]').waitFor();
    }

    const params = new URL(page.url()).searchParams;
    assert.equal(params.get("famille"), "Suspensions");
    assert.equal(params.get("designer"), "Studio fictif");
    assert.equal(params.get("tri"), "prix-asc");
    assert.equal(await premiere(), "/app/catalogue/221");
    assert.deepEqual(await page.pageErrors(), [], "Filtres et pagination du catalogue");
  } finally {
    suite.resolve();
    await page.close();
  }
}
