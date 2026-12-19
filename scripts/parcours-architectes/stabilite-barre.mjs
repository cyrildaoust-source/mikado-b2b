import assert from "node:assert/strict";

// Retenir Inter jusqu'au premier rendu, même sur une connexion rapide.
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
      if (requete.resourceType() === "font" && requete.url().includes("inter-latin")) {
        polices++;
        await attente;
      }
      return route.continue();
    });
    await page.goto(base + "/app/quotes/3", { waitUntil: "domcontentloaded" });
    assert.equal(await page.locator("html").getAttribute("lang"), locale.slice(0, 2));
    await page.locator(".rooms-fold").waitFor();
    const barre = page.locator(".section-toolbar:has(.product-section-title)");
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
    assert.equal(avant.length, 3);
    assert.ok(polices > 0, "Aucune police en attente");
    liberer();
    await page.evaluate(() => document.fonts.ready);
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
    for (const width of [390, 701, 1440]) await verifier(browser, base, locale, width);
  }
}
