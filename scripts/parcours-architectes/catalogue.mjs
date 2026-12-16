import assert from "node:assert/strict";
import { ouvrir } from "./ouvrir.mjs";

const menuCategories = (page) => page.locator("details").filter({ has: page.locator('input[name="famille"]') });

async function cibleTactile(cible) {
  // Le positionnement de la liste interrompt son animation d’ouverture.
  await cible.page().locator(".brand-picker[open] > .brand-picker-list.menu-placed").waitFor();
  assert.ok(await cible.evaluate((el) => {
    const r = el.getBoundingClientRect();

    return r.width >= 44 && r.height >= 44 &&
      el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
  }), `Cible trop petite ou masquée dans la liste (${await cible.innerText()})`);
}

async function verifierListe(page, clavier = false) {
  const filtres = page.locator(".filter-disclosure[aria-expanded=false]");
  if (await filtres.isVisible()) await filtres.tap();
  const categories = menuCategories(page);
  const bouton = categories.locator("summary");
  const liste = categories.locator(".brand-picker-list");
  const recherche = liste.getByRole("searchbox");
  const premier = liste.locator("label:visible").first();

  const descendre = () => liste.evaluate((el) => {
    el.scrollTop = el.scrollHeight;

    return el.scrollTop;
  });

  const position = () => bouton.evaluate((el) => [
    scrollY, el.getBoundingClientRect().top, el.closest(".catalogue-pane")?.scrollTop,
  ]);

  if (!clavier) await bouton.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
  const avant = await position();

  await bouton.tap();
  await liste.waitFor();
  assert.ok(await descendre() > 0);
  await recherche.tap();

  if (clavier) await page.setViewportSize({ width: 390, height: 380 });
  await recherche.pressSequentially("table");
  assert.match(await premier.innerText(), /Tables de salle/);
  await cibleTactile(premier);
  await cibleTactile(liste.locator(".picker-clear"));

  if (clavier) return;

  assert.ok(await descendre() > 0);
  await bouton.tap();
  await liste.waitFor({ state: "hidden" });
  await bouton.tap();
  await liste.waitFor();
  assert.equal(await recherche.inputValue(), "");
  assert.equal(await liste.evaluate((el) => el.scrollTop), 0);
  assert.match(await premier.innerText(), /Canapés/);
  await cibleTactile(premier);
  assert.deepEqual(await position(), avant);
}

export default async function catalogue(browser, base) {
  const page = await ouvrir(browser, base, "/app/catalogue", { width: 390, height: 680 });

  try { await verifierListe(page, true); } finally { await page.close(); }

  // À 320 px, le compteur ne doit pas décaler Favoris pendant l’appui.
  const mobile = await ouvrir(browser, base, "/app/catalogue", { width: 320, height: 880 });
  try {
    await mobile.locator(".save-product").first().tap();
    const favoris = mobile.getByRole("button", { name: "Favoris · 1", exact: true });
    await favoris.tap();
    await mobile.getByRole("dialog", { name: "Favoris" }).waitFor();
  } finally { await mobile.close(); }

  for (const [width, height] of [[568, 320], [844, 390]]) {
    const paysage = await ouvrir(browser, base, "/app/catalogue?famille=Canap%C3%A9s", { width, height, mobile: true });

    try { await verifierListe(paysage); } finally { await paysage.close(); }
  }

  const devis = await ouvrir(browser, base, "/app/quotes/3", { width: 568, height: 320 });

  try {
    await devis.getByRole("button", { name: "Ajouter des produits", exact: true }).first().tap();
    const volet = devis.locator(".catalogue-pane.open");
    await volet.locator(".catalogue-card").first().waitFor();
    // Centrer le bouton une fois le tiroir en place. Pendant son entrée,
    // Playwright peut encore faire défiler le volet avant le premier appui.
    await volet.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
    await verifierListe(devis);
  } finally { await devis.close(); }

  const grille = await ouvrir(browser, base, "/app/catalogue?famille=Canap%C3%A9s", { width: 390, height: 664 });
  const liste = menuCategories(grille);
  const bouton = liste.locator("summary");
  const effacer = grille.locator("a.catalogue-reset:visible").first();
  const selection = async () => {
    const valeurs = (cases) => cases.map((c) => c.value);
    const cases = await liste.locator('[role="checkbox"][aria-checked="true"]').evaluateAll(valeurs);
    assert.deepEqual(await liste.locator("input:checked").evaluateAll(valeurs), cases);
    return cases;
  };
  let liberer;
  const attente = new Promise((ok) => { liberer = ok; });

  try {
    assert.equal(await grille.locator(".catalogue-card").count(), 5);
    await grille.locator(".filter-disclosure").tap();
    // Sur écran tactile, :active dure encore après tap(). Comparer les six
    // commandes une fois le bouton relâché et son animation de retour finie.
    await grille.locator('.filter-disclosure[aria-expanded="true"]:not(:active)')
      .evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
    const fields = await grille.locator(
      ".filter-disclosure, .catalogue-sort button, #catalogue-options summary, .catalogue-instock-toggle",
    ).evaluateAll((controls) => controls.map((control) => {
      const { left, right, height } = control.getBoundingClientRect();
      return [Math.round(left), Math.round(right), Math.round(height)];
    }));
    assert.equal(fields.length, 6);
    assert.deepEqual(fields.slice(2, 4), fields.slice(0, 2));
    assert.deepEqual(fields.slice(4), fields.slice(0, 2));
    await bouton.tap();
    await cibleTactile(liste.locator(".picker-clear-all"));
    await bouton.tap();
    await grille.route("**/app/catalogue.data*", async (route) => {
      const url = new URL(route.request().url());

      if (!url.searchParams.has("famille")) await attente;
      await route.fallback().catch(() => null);
    });
    await Promise.all([grille.waitForRequest("**/app/catalogue.data*"), effacer.tap()]);
    await bouton.tap();
    assert.deepEqual(await selection(), []);
    assert.equal(await bouton.getAttribute("title"), "Toutes les catégories");
    assert.equal(await liste.locator(".picker-clear-all").count(), 0);
    await liste.getByRole("searchbox").fill("suspen");
    await Promise.all([
      grille.waitForRequest((req) => new URL(req.url()).searchParams.get("famille") === "Suspensions"),
      liste.getByRole("checkbox", { name: /Suspensions/ }).check(),
    ]);
    liberer();
    await grille.waitForURL((u) => u.searchParams.getAll("famille").includes("Suspensions"));
    assert.deepEqual(new URL(grille.url()).searchParams.getAll("famille"), ["Suspensions"]);
    await grille.locator(".catalogue-card").nth(12).waitFor({ state: "attached" });
    assert.equal(await grille.locator(".catalogue-card").count(), 13);
    assert.equal(await liste.getByRole("searchbox").inputValue(), "suspen");
    assert.deepEqual(await selection(), ["Suspensions"]);
    await cibleTactile(liste.locator("label:visible").first());

    await grille.keyboard.press("Escape");
    await effacer.tap();
    const suite = grille.getByText("Voir plus", { exact: true });
    await suite.waitFor();
    assert.equal(await grille.locator(".catalogue-card").count(), 8);
    await suite.tap();
    await grille.locator(".catalogue-card").nth(13).waitFor({ state: "attached" });
    // Retenir la grille de destination. Tant que les anciennes cartes sont là,
    // aucune catégorie ne doit être annoncée si les cases sont encore vides.
    let reprendre;
    const blocage = new Promise((ok) => { reprendre = ok; });
    await grille.route("**/app/catalogue.data*", async (route) => {
      if (new URL(route.request().url()).searchParams.has("famille")) await blocage;
      await route.fallback().catch(() => null);
    });
    const retour = grille.goBack();
    try {
      await grille.locator('.catalogue-grid[aria-busy="true"]').waitFor();
      assert.deepEqual(await selection(), []);
      assert.equal(await bouton.getAttribute("title"), "Toutes les catégories");
    } finally { reprendre(); }
    await retour;
    await grille.waitForFunction(() => document.querySelectorAll(".catalogue-card").length === 13);
    assert.equal(await bouton.getAttribute("title"), "Suspensions");
    assert.deepEqual(await selection(), ["Suspensions"]);
    const tri = grille.locator(".catalogue-sort button");
    await tri.tap();
    await grille.getByRole("menuitemradio", { name: /Prix décroissant/ }).tap();
    await grille.waitForURL((url) => url.searchParams.get("tri") === "prix-desc");
    assert.deepEqual(await selection(), ["Suspensions"]);
    await tri.tap();
    assert.match(await grille.getByRole("menuitemradio", { checked: true }).innerText(), /Prix décroissant/);
    await grille.getByRole("menuitemradio", { name: "Pertinence" }).tap();
    await grille.waitForURL((url) => !url.searchParams.get("tri"));
  } finally {
    liberer();
    await grille.close();
  }
}
