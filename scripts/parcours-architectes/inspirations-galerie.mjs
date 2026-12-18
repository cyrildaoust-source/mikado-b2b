import assert from "node:assert/strict";
import { ouvrir } from "./ouvrir.mjs";

// Coordonnées dans le document, indépendantes du défilement et du nombre de colonnes.
const positions = (images) => images.evaluateAll((elements) => elements.map((image) => {
  const { x, y, width, height } = image.getBoundingClientRect();

  return { src: image.src, cadre: [x, y + scrollY, width, height] };
}));

async function galerie(browser, base, width, height, index) {
  const page = await ouvrir(browser, base, "/app/inspirations?liste", { width, height });
  const scripts = Promise.withResolvers();
  const suite = Promise.withResolvers();
  const adresse = base + "/app/inspirations?pour=p%3A2";
  const images = page.locator(".scene-open img");
  const actions = page.locator(".scene-paging");
  const fenetre = page.locator(".scene-dialog");
  const curseurs = [];
  const descendre = () => page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));

  const verifierLargeur = async () => assert.ok(await page.evaluate(() =>
    document.documentElement.scrollWidth <= document.documentElement.clientWidth), `Débordement à ${width} px`);

  try {
    // Garder le premier rendu HTML visible avant que React prenne la main.
    await page.route("**/*.js*", async (route) => {
      if (route.request().resourceType() === "script") await scripts.promise;
      await route.fallback();
    });

    // Retenir la première suite, même si le préchargement commence dès l’hydratation.
    await page.route((url) => url.searchParams.has("apres"), async (route) => {
      curseurs.push(new URL(route.request().url()).searchParams.get("apres"));

      if (curseurs.length > 1) return route.continue();
      await suite.promise;
      await route.fulfill({ status: 503, body: "Indisponible" });
    });
    await page.goto(adresse, { waitUntil: "commit" });
    await images.nth(7).waitFor();
    await page.waitForFunction(() => getComputedStyle(document.querySelector(".scene-gallery > ul")).columnCount !== "auto");
    await page.evaluate(() => document.fonts.ready);
    const initial = await positions(images);
    assert.equal(initial.length, 8);
    scripts.resolve();
    await page.waitForLoadState("load");
    await descendre();
    await page.locator('.scene-gallery[aria-busy="true"]').waitFor();
    assert.deepEqual(await positions(images), initial, "La grille a bougé à l’hydratation");
    const tete = Math.min(...initial.map(({ cadre }) => cadre[1]));
    const colonnes = new Set(initial.map(({ cadre }) => cadre[0]));
    assert.equal(initial.filter(({ cadre }) => cadre[1] === tete).length, colonnes.size,
      `Les premières photos des colonnes sont décalées à ${width} px`);
    const priorites = await images.evaluateAll((elements) => elements.map((image) => image.loading));
    assert.deepEqual(priorites, initial.map(({ cadre }) => cadre[1] === tete ? "eager" : "lazy"),
      "Charger en priorité le haut de chaque colonne");
    await verifierLargeur();
    suite.resolve();
    const reprendre = actions.getByRole("button", { name: "Réessayer" });
    await reprendre.waitFor();
    assert.equal(curseurs.length, 1, `Requêtes en double sur une connexion lente : ${curseurs.join(", ")}`);
    assert.deepEqual(await positions(images), initial, "Perte de la grille pendant une erreur");

    const hauteur = await reprendre.evaluate(async (el) => {
      await Promise.allSettled(el.getAnimations().map((a) => a.finished));

      return el.getBoundingClientRect().height;
    });

    assert.ok(hauteur >= 44, `Cible de reprise trop petite à ${width} px (${hauteur} px)`);

    if (width > 820) {
      await reprendre.press("Enter");
      await page.waitForFunction(() => document.querySelectorAll(".scene-open")[8] === document.activeElement);
    } else await reprendre.tap();

    await images.nth(8).waitFor();
    assert.equal(curseurs[1], curseurs[0], "La reprise a sauté un lot");

    // Les lots suivants s’ajoutent sans clic, même après l’erreur.
    await descendre();
    await images.nth(16).waitFor();
    const resultat = await positions(images);
    const cadres = new Map(resultat.map(({ src, cadre }) => [src, cadre]));
    assert.equal(cadres.size, resultat.length, "Ambiance en double");

    for (const { src, cadre } of initial)
      assert.deepEqual(cadres.get(src), cadre, `Déplacement d’une image à ${width} px`);

    assert.equal(page.url(), adresse);
    await verifierLargeur();

    // Le même schéma de test dessert les trois tailles. Enregistrer des images distinctes.
    const carte = page.locator(".scene-open").nth(16 + index);
    await carte.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
    const haut = await page.evaluate(() => scrollY);
    assert.ok(haut > 0);
    const src = await carte.locator("img").getAttribute("src");
    await carte.click();
    const enregistrer = fenetre.getByRole("button", { name: "Enregistrer", exact: true });
    await enregistrer.click();
    await fenetre.waitFor({ state: "detached" });
    await carte.locator('[data-saved="true"]').waitFor();
    assert.equal(await page.evaluate(() => scrollY), haut, "Déplacement après enregistrement");
    await carte.click();
    await fenetre.getByRole("link", { name: "Voir le produit" }).click();
    await page.waitForURL((url) => url.pathname.startsWith("/app/catalogue/") && url.searchParams.get("devis") === "2");
    await page.locator("#product-add").waitFor({ state: "attached" });
    await page.goBack();
    await page.waitForURL(adresse);
    await carte.locator('[data-saved="true"]').waitFor();
    assert.equal(await carte.locator("img").getAttribute("src"), src);
    await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
    assert.equal(await page.evaluate(() => scrollY), haut, "Position perdue au retour de fiche");

    const recherche = page.getByRole("searchbox", { name: "Rechercher une inspiration" });
    await recherche.fill("Vertigo");
    await recherche.press("Enter");
    await page.waitForURL((url) => url.searchParams.get("q") === "Vertigo");
    assert.equal(new URL(page.url()).searchParams.get("pour"), "p:2");
    await page.waitForFunction(() => document.querySelectorAll(".scene-open").length === 3);
    assert.equal(await actions.count(), 0, "Suite affichée après la dernière image");
    await verifierLargeur();
    assert.deepEqual(await page.pageErrors(), [], `Galerie à ${width} px`);
  } finally {
    scripts.resolve();
    suite.resolve();
    await page.close();
  }
}

export default async function inspirationsGalerie(browser, base) {
  await galerie(browser, base, 320, 568, 0);
  await galerie(browser, base, 768, 1024, 1);
  await galerie(browser, base, 1440, 900, 2);
}
