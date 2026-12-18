// Exécuter avec le serveur local de contrôle visuel et ses données de démo.
// Ce parcours crée un carnet et manipule les éléments d'une planche de démo.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import sharp from "sharp";
import { whiteboard } from "./interface/interactions.mjs";

const base = new URL(process.argv[2] ?? "http://localhost:3001");

assert.ok(
  process.env.APP_DEMO_MODE === "true" && ["localhost", "127.0.0.1"].includes(base.hostname),
  "Le contrôle du dessin requiert une démo locale",
);

const browser = await chromium.launch();

const page = await browser.newPage({
  baseURL: base.origin,
  locale: "fr-BE",
  isMobile: true,
  hasTouch: true,
  viewport: { width: 320, height: 568 },
});

page.setDefaultTimeout(8000);

const errors = [];

page.on("pageerror", (e) => errors.push(e.message));

const input = await page.context().newCDPSession(page);

const touch = (type, ...points) =>
  input.send("Input.dispatchTouchEvent", {
    type: "touch" + type,
    touchPoints: points.map(([x, y], i) => ({ x, y, id: i + 1 })),
  });

const nextFrame = () => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

const rotate = async (width, height) => {
  await page.setViewportSize({ width, height });
  await nextFrame();
};

const button = (name) => page.getByRole("button", { name, exact: true });

async function ajouterPhoto(input, photos, saved) {
  const before = await photos.count();
  const buffer = await sharp({ create: { width: 120, height: 80, channels: 3, background: "#ae7362" } }).png().toBuffer();
  await input.setInputFiles({ name: "terre-cuite.png", mimeType: "image/png", buffer });
  await photos.nth(before).waitFor();
  await saved.waitFor({ state: "attached" });
  await page.reload({ waitUntil: "networkidle" });
  assert.equal(await photos.count(), before + 1, "La photo ajoutée manque après rechargement");
}

// Contrôler aussi les images de la planche avant le chargement du script.
async function premierAffichage(path, surface) {
  const preview = await browser.newPage({
    baseURL: base.origin, javaScriptEnabled: false, isMobile: true, hasTouch: true,
    viewport: { width: 390, height: 844 },
  });
  try {
    await preview.route("**/*", (route) =>
      ["font", "stylesheet"].includes(route.request().resourceType()) ? route.abort() : route.continue(),
    );
    await preview.goto(path);
    for (const [width, height] of [[280, 653], [390, 844], [820, 1180], [1440, 900]]) {
      await preview.setViewportSize({ width, height });
      const sheet = preview.locator(surface).first();
      const box = await sheet.boundingBox();
      assert.ok(box && box.width >= width * 0.4 && box.height > 100 && box.y < height - 100,
        `${surface} inaccessible sans les ressources externes à ${width} px`);
      assert.ok(await sheet.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + 60));
      }), `${surface} recouverte à ${width} px`);
      assert.equal(await preview.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    }
    return await preview.locator(".mbe-board .mood-photo img").evaluateAll(
      (images) => images.filter((img) => img.naturalWidth && img.clientWidth).map((img) => img.alt),
    );
  } finally {
    await preview.close();
  }
}

async function carnet() {
  // Le dessin utilise le canevas Excalidraw. Le contrôle partagé dessine
  // au doigt, recharge la page et vérifie les deux formes dans la scène.
  await rotate(375, 700);
  await whiteboard(page, base.origin, true);
  const surface = page.locator(".cn-whiteboard canvas.interactive");
  for (const [w, h] of [[320, 568], [568, 320], [768, 1024], [1024, 768]]) {
    await rotate(w, h);
    const rect = await surface.boundingBox();
    assert.ok(rect && rect.width >= 280 && rect.height > 100 && rect.y + rect.height <= h + 1,
      "Tableau inaccessible après rotation à " + w + " × " + h);
    assert.ok(await surface.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === el;
    }), "Canevas couvert au centre");
  }

  // Une modification hors ligne doit rester récupérable et ne partir
  // qu’une seule fois au retour du réseau.
  const key = "mikado-carnet-page:";
  const status = page.locator(".cn-status");
  await surface.click();
  await page.context().setOffline(true);
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("ControlOrMeta+d");
  await status.filter({ hasText: "Hors ligne" }).waitFor({ state: "attached" });
  assert.equal(await page.evaluate((prefix) => {
    const k = Object.keys(localStorage).find((k) => k.startsWith(prefix));
    return k && JSON.parse(localStorage.getItem(k)).content.scene.elements.length;
  }, key), 4, "Copie locale de la scène incomplète");
  const saved = page.waitForResponse((response) =>
    response.url().endsWith("/api") && response.request().postData()?.includes('"save-page"'));
  await page.context().setOffline(false);
  const response = await saved;
  assert.equal(response.status(), 200);
  assert.equal(response.request().postDataJSON().content.scene.elements.length, 4);
  await status.filter({ hasText: "Enregistré" }).waitFor({ state: "attached" });
  assert.equal(await page.evaluate((prefix) => Object.keys(localStorage).some((k) => k.startsWith(prefix)), key), false);
  console.log("Excalidraw OK · dessin tactile, sauvegarde, rotation et reprise hors ligne");
}

async function planche() {
  await page.goto("/app/devis", { waitUntil: "networkidle" });
  const href = await page.locator('a[href^="/app/quotes/"]').first().getAttribute("href");
  assert.match(href, /^\/app\/quotes\/\d+$/);
  const firstPhotos = await premierAffichage(href + "/moodboard", ".mbe-board");
  assert.ok(firstPhotos.length >= 2, "Les photos du devis doivent apparaître avant le chargement du script");
  await page.goto(href + "/moodboard", { waitUntil: "networkidle" });
  const board = page.locator(".mbe-board");
  const photos = board.locator(".mood-photo");
  await photos.nth(1).waitFor();
  assert.deepEqual(await photos.locator("img").evaluateAll((images) => images.map((img) => img.alt)), firstPhotos);
  await rotate(390, 844);

  if (await page.locator(".mbe-library-closed").count()) await page.locator(".mbe-library-close").tap();

  for (const [w, h] of [[240, 320], [320, 240], [480, 320], [568, 320], [844, 390], [932, 430], [768, 1024]]) {
    await rotate(w, h);
    const r = await board.boundingBox();
    const minWidth = h < 300 ? 180 : 190;
    assert.ok(r && r.width >= minWidth && r.height >= 100 && r.y + r.height <= h, `Planche inaccessible à ${w} × ${h}`);
    assert.ok(await board.evaluate((el) => {
      const box = el.getBoundingClientRect();

      return el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
    }), "La bibliothèque masque la planche");
  }

  const first = await photos.first().boundingBox();
  const other = await photos.nth(1).boundingBox();
  const start = [first.x + first.width / 2, first.y + first.height / 2];
  const moved = [start[0] + 30, start[1] - 25];
  const second = [other.x + other.width / 2, other.y + other.height / 2];
  await touch("Start", start);
  await touch("Move", moved);
  await touch("Start", moved, second);
  await touch("Move", moved, [second[0] + 25, second[1] - 20]);
  await touch("End");
  await nextFrame();
  assert.deepEqual(await photos.nth(1).boundingBox(), other, "Le second doigt a déplacé une autre photo");
  const end = await photos.first().boundingBox();
  assert.ok(Math.abs(end.x - first.x - 30) < 2 && Math.abs(end.y - first.y + 25) < 2);
  // Après le déplacement, toucher la marge du fond rend les outils d'ajout.
  assert.equal(await board.locator(".mood-item.selected").count(), 1);
  await board.tap({ position: { x: 7, y: 7 } });
  await nextFrame();
  assert.equal(await board.locator(".mood-item.selected").count(), 0, "Le fond garde la photo sélectionnée");
  assert.ok(await page.locator(".mbe-toolbar").getByRole("button", { name: "Texte", exact: true }).isVisible(),
    "Le bouton Texte manque après la désélection");

  await board.locator(".mood-text").first().tap();
  const toolbar = page.locator(".mbe-toolbar");

  for (const [w, h] of [[1024, 768], [768, 1024], [320, 568]]) {
    await rotate(w, h);
    await toolbar.getByRole("combobox", { name: "Style du texte" }).waitFor();
    const covered = await toolbar.locator("button:visible,select:visible").evaluateAll((buttons) =>
      buttons.filter((el) => {
        const r = el.getBoundingClientRect();
        return !el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
      }).map((el) => el.ariaLabel || el.textContent));
    assert.deepEqual(covered, [], `Commandes masquées à ${w} × ${h}`);
  }
  await button("Modifier").tap();
  await rotate(320, 340);
  const editor = await page.getByRole("textbox", { name: "Texte de la planche" }).boundingBox();
  assert.ok(editor && editor.width > 180 && editor.height >= 60 && editor.y + editor.height <= 340 &&
    editor.x + editor.width <= 320, "Le clavier masque la saisie sur la planche");
  await button("Terminer la sélection").tap();
  await nextFrame();
  assert.equal(await board.locator(".mood-item.selected").count(), 0, "La fermeture du clavier a intercepté la validation");

  await rotate(390, 844);
  await ajouterPhoto(page.getByLabel("Photos à ajouter"), photos, page.locator(".mbe-status.saved"));
  console.log("Planche OK · rotation du téléphone et de la tablette, déplacement avec un deuxième contact");

  // Le menu n'a encore jamais été ouvert après ce rechargement. Une coupure
  // ne doit priver le téléphone ni d'Annuler ni de la reprise du dessin.
  await page.context().setOffline(true);
  const image = await photos.first().boundingBox();
  const x = image.x + image.width / 2;
  const y = image.y + image.height / 2;
  await touch("Start", [x, y]);
  await touch("Move", [x + 20, y + 12]);
  await touch("End");
  await page.locator(".mbe-status.error").waitFor({ state: "attached" });
  await button("Recadrer").tap();
  await nextFrame();
  await button("Réessayer").waitFor();
  for (const [command, dx] of [["Annuler", 0], ["Rétablir", 20]]) {
    await page.locator(".mbe-top-menu button").first().tap();
    await page.getByRole("dialog").getByRole("button", { name: command, exact: true }).tap();
    await nextFrame();
    const box = await photos.first().boundingBox();
    assert.ok(Math.abs(box.x - image.x - dx) <= 1, `${command} hors ligne a échoué`);
  }
  await page.locator(".mbe-status.error").waitFor({ state: "attached" });
  await page.context().setOffline(false);
  await page.locator(".mbe-status.saved").waitFor({ state: "attached" });
  console.log("Planche hors ligne OK · annuler, rétablir, retrouver la sauvegarde à la reconnexion");

  // Le devis doit apparaître à sa largeur définitive même si sa feuille de
  // style arrive après les données. Observer la première image à l'écran.
  let styleRequests = 0;
  await page.route(/\.css(\?|$)/, async (route) => {
    styleRequests++;
    await new Promise((resolve) => setTimeout(resolve, 1200));
    await route.continue();
  });
  const firstFrame = page.waitForFunction(() => document.querySelector(".quote-title")?.getBoundingClientRect().width);
  await page.locator(`a[href="${href}"]:visible`).first().tap();
  const width = await (await firstFrame).jsonValue();
  assert.ok(styleRequests > 0, "La feuille du devis n’a pas été retardée");
  await page.waitForFunction(() => document.querySelector('link[rel="stylesheet"]')?.sheet);
  await nextFrame();
  const title = await page.locator(".quote-title").first().boundingBox();
  assert.ok(title && Math.abs(title.width - width) <= 1, "Le titre du devis a bougé au retour de la planche");
  await page.goBack();
  await board.waitFor();
  const restored = await board.boundingBox();
  assert.ok(restored && restored.width >= 300 && restored.height >= 160, "La planche a perdu son cadre au retour");
  console.log("Retour au devis OK · titre stable même si les styles tardent");
}

try {
  await carnet();
  await planche();
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
