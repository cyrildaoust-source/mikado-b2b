import assert from "node:assert/strict";
import { ouvrir } from "./ouvrir.mjs";

// Coordonnées dans le document, indépendantes du défilement et du nombre de colonnes.
const positions = (images) => images.evaluateAll((elements) => elements.map((image) => {
  const { x, y, width, height } = image.getBoundingClientRect();

  return { src: image.src, cadre: [x, y + scrollY, width, height] };
}));

// Chaque colonne a sa propre hauteur, même à la jonction de deux lots.
function verifierMosaique(photos, largeur) {
  const colonnes = largeur <= 300 ? 1 : largeur <= 700 ? 2 : largeur <= 1000 ? 3 : 4;
  const haut = Math.min(...photos.map(({ cadre }) => cadre[1]));
  const premiere = photos.slice(0, colonnes).map(({ cadre }) => cadre);
  const ecart = colonnes === 1 ? 6 : premiere[1][0] - premiere[0][0] - premiere[0][2];
  assert.ok(Math.abs(ecart - (largeur <= 700 ? 6 : 8)) < 1, `Espacement horizontal de ${ecart} px à ${largeur} px`);
  for (let i = 1; i < premiere.length; i++) {
    const [x, , taille] = premiere[i - 1];
    assert.ok(Math.abs(premiere[i][0] - x - taille - ecart) < 1, `Colonne ${i + 1} décalée à ${largeur} px`);
  }

  const bas = new Map();

  for (const [index, { cadre: [x, y, , hauteur] }] of photos.entries()) {
    const mesure = y - (bas.get(x) ?? haut);
    const attendu = bas.has(x) ? ecart : 0;
    assert.ok(Math.abs(mesure - attendu) < 1,
      `À ${largeur} px, espace avant la photo ${index + 1} de ${mesure} px au lieu de ${attendu} px`);
    bas.set(x, y + hauteur);
  }
  assert.equal(bas.size, colonnes, `Nombre de colonnes à ${largeur} px`);
}

// Un petit écran peut aussi être une fenêtre rétrécie par le zoom ou le clavier.
async function petitEcran(browser, base) {
  const page = await ouvrir(browser, base, "/app/inspirations?liste", { width: 256, height: 192 });
  try {
    await page.setExtraHTTPHeaders({ "Save-Data": "on" });
    const suites = [];
    page.on("request", (req) => {
      if (new URL(req.url()).searchParams.has("apres")) suites.push(req.url());
    });
    await page.addInitScript(() => {
      Reflect.deleteProperty(window, "IntersectionObserver");
      Reflect.deleteProperty(window, "ResizeObserver");
    });
    await page.goto(base + "/app/inspirations", { waitUntil: "networkidle" });
    const images = page.locator(".scene-open img");
    assert.equal(await images.count(), 8);
    await page.locator(".scene-paging button").tap();
    await images.nth(15).waitFor();
    assert.equal(suites.length, 1, "Un geste doit suffire pour charger la suite sans observateur");
    for (const [width, height] of [[160, 144], [240, 320], [256, 192], [300, 500], [301, 500]]) {
      await page.setViewportSize({ width, height });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        `Débordement sur un écran de ${width} px`);
      verifierMosaique(await positions(images), width);
    }
    await page.locator(".scene-open").first().tap();
    const fenetre = page.locator(".scene-dialog");
    await fenetre.waitFor();
    await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
    for (const [width, height] of [[256, 192], [160, 144], [280, 653]]) {
      await page.setViewportSize({ width, height });
      await page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, [width, height]);
      if (width === 160) {
        await fenetre.locator('select[aria-label="Liste"]').selectOption("new");
        await fenetre.getByLabel("Nom de la liste").fill("Chambre");
      }
      assert.ok(await fenetre.evaluate(async (el) => {
        await Promise.allSettled(el.getAnimations().map((a) => a.finished));
        const form = el.querySelector(".scene-save");
        const actions = el.querySelector(".scene-actions");
        return el.scrollWidth <= el.clientWidth && actions.getBoundingClientRect().top >= form.getBoundingClientRect().bottom;
      }), `Formulaire recouvert ou coupé à ${width} × ${height}`);
    }
    await fenetre.getByRole("button", { name: "Annuler" }).tap();
    await fenetre.waitFor({ state: "detached" });
    assert.deepEqual(await page.pageErrors(), []);
  } finally {
    await page.close();
  }
}

// Couvrir l'entrée directe et les deux ordres d'arrivée de la réponse
// classique et du balayage en reprenant une ancienne adresse de pagination.
async function premierBalayage(browser, base, reponsePrete, flux = false) {
  const page = await ouvrir(browser, base, "/app/inspirations?liste", { width: 390, height: 320 });
  const suite = Promise.withResolvers();
  const curseurs = [];
  try {
    await page.route((url) => url.searchParams.has("suite"), async (route) => {
      curseurs.push(new URL(route.request().url()).searchParams.get("apres"));
      await suite.promise;
      await route.continue();
    });
    const demande = !flux && page.waitForRequest((req) => new URL(req.url()).searchParams.has("suite"));
    await page.goto(base + "/app/inspirations" + (flux ? "" : "?apres=ancien"), { waitUntil: "domcontentloaded" });
    await demande;
    await page.evaluate(() => document.fonts.ready);
    const images = page.locator(".scene-open img");
    if (reponsePrete) {
      if (!flux) suite.resolve();
      await page.waitForLoadState("networkidle");
    }
    if (flux) assert.equal(curseurs.length, 0, "La suite fournie par le flux a été redemandée");
    const debut = await positions(images);
    assert.equal(debut.length, 8, "Conserver uniquement le premier lot au repos");
    const geste = (x, y) => images.first().evaluate((el, [x, y]) => {
      const envoyer = (type, clientX, clientY) => el.dispatchEvent(Object.assign(
        new Event(type, { bubbles: true }), { touches: type === "touchend" ? [] : [{ clientX, clientY }] },
      ));
      envoyer("touchstart", 80, 260);
      if (x || y) envoyer("touchmove", 80 + x, 260 + y);
      envoyer("touchend");
    }, [x, y]);
    await geste(0, 0);
    await geste(40, -8);
    await geste(0, 40);
    await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
    assert.equal(await images.count(), 8, "Un appui ou un mouvement dans une autre direction a lancé la suite");
    await geste(0, -40);
    if (!reponsePrete) {
      await page.evaluate(() => scrollTo({ top: 80, behavior: "instant" }));
      suite.resolve();
    }
    await images.nth(15).waitFor();
    if (flux) suite.resolve();
    assert.equal(await page.evaluate(() => scrollY), reponsePrete ? 0 : 80);
    const photos = await positions(images);
    assert.deepEqual(photos.slice(0, 8), debut);
    assert.equal(new Set(photos.map((p) => p.src)).size, photos.length);
    assert.equal(new Set(curseurs).size, curseurs.length, "Lot demandé plusieurs fois au premier geste");
    assert.deepEqual(await page.pageErrors(), []);
  } finally {
    suite.resolve();
    await page.close();
  }
}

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
    // L'économiseur de données conserve la pagination à la demande.
    await page.setExtraHTTPHeaders({ "Save-Data": "on" });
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
    await page.waitForFunction(() => new Set([...document.querySelectorAll(".scene-open")]
      .map((el) => el.getBoundingClientRect().x)).size > 1);
    await page.evaluate(() => document.fonts.ready);
    const initial = await positions(images);
    assert.equal(initial.length, 8);
    const priorites = await images.evaluateAll((elements) => elements.map((image) => image.loading));
    assert.deepEqual(priorites, initial.map((_, i) => i < 4 ? "eager" : "lazy"),
      "Charger en priorité les quatre premières photos avant le défilement");
    scripts.resolve();
    await page.waitForLoadState("load");
    await descendre();
    await page.locator('.scene-gallery[aria-busy="true"]').waitFor();
    assert.deepEqual(await positions(images), initial, "La grille a bougé à l’hydratation");
    verifierMosaique(initial, width);
    // Un geste sur la photo ne doit pas figer la largeur du bouton à chaque balayage.
    await images.first().dispatchEvent("pointerdown", { pointerType: "touch" });
    assert.equal(await page.locator(".scene-open").first().evaluate((el) => el.style.minWidth), "");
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
    await images.nth(23).waitFor();
    const resultat = await positions(images);
    const sources = resultat.map(({ src }) => src);
    const prioritaires = await images.evaluateAll((elements) => elements
      .filter((image) => image.getAttribute("fetchpriority") === "high").map((image) => image.src));
    assert.deepEqual(prioritaires, sources.slice(0, 4), "Les lots suivants ne doivent pas concurrencer les premières photos");
    assert.equal(new Set(sources).size, resultat.length, "Ambiance en double");
    assert.deepEqual(resultat.slice(0, initial.length), initial, `Déplacement ou permutation à ${width} px`);

    assert.equal(page.url(), adresse);
    await verifierLargeur();
    verifierMosaique(resultat, width);

    // Traverser les deux seuils avec les trois lots déjà présents, sans modifier l’ordre de lecture.
    if (width > 1000) {
      for (const largeur of [1001, 1000, 701, 700, width]) {
        await page.setViewportSize({ width: largeur, height });
        const apres = await positions(images);
        assert.deepEqual(apres.slice(0, resultat.length).map(({ src }) => src), sources,
          `Ordre des photos modifié à ${largeur} px`);
        verifierMosaique(apres, largeur);
      }
    }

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

// La seconde photo doit déjà être en route quand on appuie sur la flèche.
async function photoSuivante(browser, base) {
  const page = await ouvrir(browser, base, "/app/inspirations?liste", { width: 939, height: 652 });
  const fenetre = page.locator(".scene-dialog");
  const detail = "https://cdn.shopify.com/test/detail.svg";
  const suite = Promise.withResolvers();
  let demandes = 0;
  let svg;
  try {
    // Servir le SVG « Détail » de la démo via le réseau au lieu de l’intégrer au HTML.
    await page.route(base + "/app/inspirations", async (route) => {
      const response = await route.fetch();
      const dessin = /data:image\/svg\+xml;charset=utf-8,([^"\\\s]*D%C3%A9tail[^"\\\s]*)/g;
      const body = (await response.text()).replace(dessin, (_, source) => {
        svg = decodeURIComponent(source);
        return detail;
      });
      await route.fulfill({ response, body });
    });
    await page.route(detail + "*", async (route) => {
      demandes++;
      await suite.promise;
      await route.fulfill({ contentType: "image/svg+xml", body: svg });
    });
    await page.goto(base + "/app/inspirations", { waitUntil: "networkidle" });
    assert.ok(svg, "Seconde vue de la démo absente");
    const [requete] = await Promise.all([
      page.waitForRequest(detail + "*"),
      page.locator(".scene-open").first().click(),
    ]);
    await fenetre.getByRole("button", { name: "Projet", exact: true }).click();
    const active = fenetre.locator('.scene-detail img:visible:not([aria-hidden="true"])').first();
    await active.evaluate((img) => img.decode());
    const position = () => fenetre.evaluate(async (el) => {
      await document.fonts.ready;
      await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
      const panneau = el.querySelector(".modal-scroll");
      const cadres = [el, ...el.querySelectorAll(".scene-steppers button")].map((element) => {
        const { x, y, width, height } = element.getBoundingClientRect();
        return [x, y, width, height];
      });
      return { cadres, scrollY, defilement: [el, panneau].map((e) => [e.scrollTop, e.scrollHeight - e.clientHeight]) };
    });
    const avant = await position();
    assert.ok(avant.defilement.every(([haut, ecart]) => haut === 0 && ecart <= 1), "Défilement superflu à l’ouverture");
    await fenetre.getByRole("button", { name: "Photo suivante" }).click();
    await fenetre.getByText("2 / 2", { exact: true }).waitFor();
    assert.deepEqual(await position(), avant, "La fenêtre ou les flèches ont bougé pendant le chargement");
    await fenetre.getByRole("button", { name: "Liste personnelle" }).click();
    const enregistrer = fenetre.getByRole("button", { name: "Enregistrer", exact: true });
    assert.ok(await enregistrer.isDisabled(), "Une photo en attente peut être enregistrée");
    suite.resolve();
    await page.waitForFunction((url) => {
      const image = document.querySelector('.scene-detail img:not([hidden], [aria-hidden="true"])');
      return image?.currentSrc === url && image.complete && image.naturalWidth > 0;
    }, requete.url());
    assert.equal(await active.evaluate((img) => img.currentSrc), requete.url());
    await fenetre.locator('button[type="submit"]:enabled').waitFor();
    await fenetre.getByRole("button", { name: "Projet", exact: true }).click();
    assert.deepEqual(await position(), avant, "La seconde photo déplace les commandes");
    assert.equal(demandes, 1, "La seconde photo a été demandée deux fois");
    assert.deepEqual(await page.pageErrors(), []);
  } finally {
    suite.resolve();
    await page.close();
  }
}

// Couper uniquement le bloc différé. La page est lisible mais la promesse
// de la suite n'est ni résolue ni rejetée par le navigateur.
async function fluxInterrompu(browser, base) {
  const page = await ouvrir(browser, base, "/app/inspirations?liste", { width: 240, height: 320 });
  let coupe = false;
  const curseurs = [];
  try {
    await page.route(base + "/app/inspirations", async (route) => {
      const response = await route.fetch();
      const html = await response.text();
      const body = html.replace(/<script[^>]*>window\.__reactRouterContext\.streamController\.enqueue\("P\d+:[\s\S]*?<\/script>/, "");
      coupe = body !== html;
      await route.fulfill({ response, body });
    });
    page.on("request", (req) => {
      const cursor = new URL(req.url()).searchParams.get("apres");
      if (cursor) curseurs.push(cursor);
    });
    await page.goto(base + "/app/inspirations", { waitUntil: "domcontentloaded" });
    assert.ok(coupe, "Le bloc différé doit avoir été supprimé");
    const images = page.locator(".scene-open img");
    await page.locator(".scene-wait").first().waitFor();
    const position = await images.nth(7).evaluate((image) => {
      const top = Math.floor(image.getBoundingClientRect().bottom + scrollY) + 100;
      scrollTo({ top, behavior: "instant" });
      return top;
    });
    await images.nth(15).waitFor();
    await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
    assert.equal(await page.evaluate(() => scrollY), position, "Recul du défilement à la reprise");
    assert.ok(curseurs.length > 0 && new Set(curseurs).size === curseurs.length);
    assert.deepEqual(await page.pageErrors(), []);
  } finally {
    await page.close();
  }
}

export default async function inspirationsGalerie(browser, base) {
  await photoSuivante(browser, base);
  await petitEcran(browser, base);
  await premierBalayage(browser, base, true, true);
  await premierBalayage(browser, base, true);
  await premierBalayage(browser, base, false);
  await fluxInterrompu(browser, base);
  await galerie(browser, base, 320, 568, 0);
  await galerie(browser, base, 768, 1024, 1);
  await galerie(browser, base, 1440, 900, 2);
}
