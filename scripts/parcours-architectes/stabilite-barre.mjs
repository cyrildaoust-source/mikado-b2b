import assert from "node:assert/strict";

// Retenir toutes les polices distantes jusqu'au premier rendu.
async function verifier(browser, base, locale, width) {
  const page = await browser.newPage({
    locale, viewport: { width, height: 900 }, isMobile: width <= 700,
    hasTouch: width <= 820, serviceWorkers: "block",
  });
  let liberer;
  const attente = new Promise((ok) => { liberer = ok; });
  let polices = 0;
  try {
    await page.route("**/*", async (route) => {
      const requete = route.request();
      if (new URL(requete.url()).origin !== base) return route.abort();
      if (requete.resourceType() === "font") {
        polices++;
        await attente;
      }
      return route.continue();
    });
    await page.goto(base + "/app/quotes/3", { waitUntil: "domcontentloaded" });
    assert.equal(await page.locator("html").getAttribute("lang"), locale.slice(0, 2));
    await page.locator(".rooms-fold").waitFor();
    const barre = page.locator(".section-toolbar:has(.product-section-title)");
    // Un retour à la ligne du nom déplace aussi la galerie qui sert de repère
    // à la barre. Mesurer l'en-tête séparément, au-dessus du bandeau de démo.
    const entete = () => page.locator(".quote-header").evaluate((el) => {
      const titre = el.querySelector(".quote-title textarea");
      const { width, height } = titre.getBoundingClientRect();
      const actions = el.querySelector(".header-actions").getBoundingClientRect();
      return {
        largeur: width,
        hauteur: height,
        multiligne: titre.clientHeight > 2 * parseFloat(getComputedStyle(titre).lineHeight),
        coupe: titre.scrollHeight > titre.clientHeight + 1 || titre.scrollWidth > titre.clientWidth + 1,
        positionActions: [actions.x, actions.y],
      };
    });
    // Partir du haut de la galerie pour inclure les sauts du sommaire,
    // sans compter le bandeau « Démonstration » absent en production.
    const positions = () => barre.evaluate((el) => {
      const haut = el.closest(".editor-grid").getBoundingClientRect().top;
      return [...el.querySelectorAll("button")].map((bouton) => {
        const { x, y, width, height } = bouton.getBoundingClientRect();
        return [x, y - haut, width, height];
      });
    });
    const avant = await positions();
    const initial = await entete();
    if (width === 320) assert.ok(initial.multiligne, "Le scénario doit afficher un nom long");
    assert.equal(initial.coupe, false);
    assert.equal(avant.length, 3);
    assert.ok(polices > 0, "Aucune police en attente");
    liberer();
    await page.evaluate(() => document.fonts.ready);
    assert.deepEqual(await entete(), initial, `L'en-tête a bougé à ${width} px en ${locale}`);
    assert.deepEqual(await positions(), avant, `La barre a bougé à ${width} px en ${locale}`);

    // Au premier appui, le bouton doit rester sous la souris jusqu'au clic.
    const ajout = barre.locator(".quote-add-actions button").last();
    await ajout.hover();
    const repos = await positions();
    await page.mouse.down();
    assert.deepEqual(await positions(), repos, `Déplacement à l'appui à ${width} px en ${locale}`);
    await page.mouse.move(1, 1);
    await page.mouse.up();

    // Une transition de géométrie peut finir avant la deuxième mesure.
    const commandes = page.locator(".quote-header .header-actions button, .devis-sommaire button, .section-toolbar button");
    const instables = await commandes.evaluateAll((boutons) => boutons.filter((b) =>
      getComputedStyle(b).transitionProperty.split(", ").some((p) =>
        /^(all$|padding|margin|font|gap|flex|.*(?:width|height)$)/.test(p))
    ).map((b) => b.innerText));
    assert.deepEqual(instables, [], "Les dimensions des commandes ne doivent pas être animées");
  } finally {
    liberer();
    await page.close();
  }
}

export default async function stabiliteBarre(browser, base) {
  for (const locale of ["fr-BE", "nl-BE", "en-GB"]) {
    for (const width of [320, 390, 701, 1440]) await verifier(browser, base, locale, width);
  }
}
