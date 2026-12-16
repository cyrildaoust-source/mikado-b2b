// Exécuter avec le serveur local de contrôle visuel et ses données de démo.
// Ce parcours crée un carnet et manipule les éléments d'une planche de démo.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import sharp from "sharp";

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

const pen = (type, x, y) =>
  input.send("Input.dispatchMouseEvent", {
    type: "mouse" + type, pointerType: "pen", button: "left", buttons: type === "Released" ? 0 : 1,
    clickCount: 1, x, y, force: 0.6,
  });

const nextFrame = () => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

const rotate = async (width, height) => {
  await page.setViewportSize({ width, height });
  await nextFrame();
};

const button = (name) => page.getByRole("button", { name, exact: true });
const option = (name) => page.getByRole("radio", { name, exact: true });
const paper = page.locator(".cn-sheet").first();
const ink = page.locator(".cn-ink path");

async function ajouterPhoto(input, photos, saved) {
  const before = await photos.count();
  const buffer = await sharp({ create: { width: 120, height: 80, channels: 3, background: "#ae7362" } }).png().toBuffer();
  await input.setInputFiles({ name: "terre-cuite.png", mimeType: "image/png", buffer });
  await photos.nth(before).waitFor();
  await saved.waitFor({ state: "attached" });
  await page.reload({ waitUntil: "networkidle" });
  assert.equal(await photos.count(), before + 1, "La photo ajoutée manque après rechargement");
}

const center = async () => {
  await nextFrame();
  const view = await page.locator(".cn-scroller").boundingBox();
  const sheet = await paper.boundingBox();

  return {
    x: (view.x + view.width / 2 - sheet.x) / sheet.width,
    y: (view.y + view.height / 2 - sheet.y) / sheet.height,
    sheet,
  };
};

function checkCenter(a, b) {
  const delta = Math.hypot((b.x - a.x) * b.sheet.width, (b.y - a.y) * b.sheet.height);
  assert.ok(delta < 2, `Le point de travail a bougé de ${delta.toFixed(1)} px`);
}

// Une visite directe sur réseau lent doit déjà montrer le papier et la
// planche si le navigateur n'a reçu que le document et les images.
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
  await page.goto("/app/carnets", { waitUntil: "networkidle" });
  await page.locator("button[value=create]").first().tap();
  await option("Stylo").waitFor();
  await premierAffichage(page.url(), ".cn-sheet");
  await rotate(300, 568);
  const zoomButton = await button("Zoomer").boundingBox();
  assert.ok(zoomButton && zoomButton.x + zoomButton.width <= 300, "Le zoom dépasse du téléphone");
  await rotate(320, 568);
  const initial = await paper.boundingBox();
  await page.locator(".cn-project").tap();
  await page.getByRole("dialog").getByRole("button", { name: "Fermer" }).tap({ timeout: 5000 });
  assert.deepEqual(await paper.boundingBox(), initial, "Le dialogue de rattachement a déplacé le papier");
  await button("Couleur et épaisseur").tap();
  await option("Bleu").tap();
  assert.deepEqual(await paper.boundingBox(), initial, "La palette déplace le papier");
  await button("Couleur et épaisseur").tap();
  await button("Zoomer").tap();
  assert.ok((await paper.boundingBox()).width > initial.width);
  await button("Dézoomer").tap();
  await rotate(375, 812);
  await touch("Start", [145, 450]);
  await touch("Move", [225, 450]);
  await touch("End");
  assert.equal(await ink.count(), 1);
  // Même la marge fait partie de la zone de geste. La gomme n'a le droit
  // ni d'effacer le trait ni de laisser une entrée dans l'historique.
  await option("Gomme").tap();
  const width = (await paper.boundingBox()).width;
  await touch("Start", [225, 450], [365, 450]);
  await touch("Move", [150, 450], [365, 450]);
  await touch("End");
  assert.ok((await paper.boundingBox()).width > width * 1.4, "Pincement avec le doigt dans la marge");
  assert.equal(await ink.count(), 1);
  await button("Annuler").tap();
  assert.equal(await ink.count(), 0);
  await rotate(768, 1024);
  await option("Stylo").tap();
  await touch("Start", [306, 500], [462, 500]);
  await touch("Move", [286, 500], [482, 500]);
  await touch("End");
  assert.equal(await ink.count(), 0, "Le pincement a laissé un trait");
  await page.locator(".cn-scroller").evaluate((el) => el.scrollTo(200, 400));
  const before = await center();
  await button("Zoomer").tap();
  const zoomed = await center();
  checkCenter(before, zoomed);
  await rotate(1024, 768);
  checkCenter(zoomed, await center());

  // Garder le dessin au doigt explicitement actif pendant le passage du stylet.
  await page.locator(".cn-status.saved").waitFor();
  await button("Doigt").tap();
  await button("Doigt").tap();
  assert.equal(await button("Doigt").getAttribute("aria-pressed"), "true");
  await pen("Pressed", 235, 332);
  await pen("Moved", 261, 343);
  const during = await paper.boundingBox();
  await button("Zoomer").tap();
  assert.deepEqual(await paper.boundingBox(), during, "La paume a changé le zoom en plein trait");
  await touch("Start", [710, 535]);
  await touch("Move", [727, 541]);
  await pen("Moved", 378, 333);
  await touch("End");

  await pen("Released", 395, 335);
  await page.locator(".cn-status.saved").waitFor();
  assert.equal(await ink.count(), 1);
  const stroke = await ink.boundingBox();
  assert.ok(Math.abs(stroke.x - 235) < 10 && Math.abs(stroke.x + stroke.width - 395) < 10, "Le trait ne suit pas le stylet");
  await page.reload({ waitUntil: "networkidle" });
  assert.equal(await ink.count(), 1, "Le tracé n'a pas été conservé");
  const placed = await ink.boundingBox();
  await option("Gomme").tap();
  await page.touchscreen.tap(placed.x + 1, placed.y + placed.height / 2);
  assert.equal(await ink.count(), 0);
  await button("Annuler").tap();
  assert.equal(await ink.count(), 1);

  // L'enregistrement de l'annulation part alors que l'on tient le trait.
  // Un deuxième doigt annule ce déplacement avant le lâcher.
  await option("Sélection").tap();
  await page.touchscreen.tap(placed.x + 4, placed.y + placed.height / 2);
  const box = await page.locator(".cn-sel").boundingBox();
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await touch("Start", [x, y]);
  await touch("Move", [x + 56, y]);
  await nextFrame();
  assert.ok((await ink.boundingBox()).x > placed.x + 40);
  await page.locator(".cn-status.saved").waitFor();
  await touch("Start", [x + 56, y], [x + 170, y]);
  await touch("End");
  assert.deepEqual(await ink.boundingBox(), placed);
  await page.reload({ waitUntil: "networkidle" });
  assert.deepEqual(await ink.boundingBox(), placed, "Un déplacement provisoire a été enregistré");

  // La capture est perdue avant le lâcher. Le point suivant est loin du
  // dernier point tracé et ne doit pas prolonger artificiellement le trait.
  await paper.evaluate((el) => {
    el.addEventListener("gotpointercapture", ({ pointerId }) => {
      el.addEventListener("pointermove", () => el.releasePointerCapture(pointerId), { once: true });
    }, { once: true });
  });
  await pen("Pressed", 250, 300);
  await pen("Moved", 360, 300);
  await nextFrame();
  await pen("Moved", 600, 530);
  await nextFrame();
  assert.equal(await paper.locator(".cn-ink > path").count(), 2, "Le trait interrompu n'a pas été conservé");
  const interrupted = await ink.last().boundingBox();
  assert.ok(Math.abs(interrupted.x + interrupted.width - 360) < 10, "Le trait se prolonge après perte de capture");
  const previousWidth = (await paper.boundingBox()).width;
  await button("Zoomer").tap();
  assert.ok((await paper.boundingBox()).width > previousWidth, "Zoom bloqué par le stylet après perte de capture");
  await pen("Released", 600, 530);
  await button("Dézoomer").tap();
  assert.equal(await ink.count(), 2, "Le lâcher tardif a doublé le trait");
  await pen("Pressed", 250, 360);
  await pen("Moved", 360, 360);
  await pen("Released", 390, 360);
  await page.touchscreen.tap(420, 400);
  assert.equal(await ink.count(), 4, "Le stylet ou le doigt reste bloqué après perte de capture");
  await page.locator(".cn-status.saved").waitFor();
  await page.reload({ waitUntil: "networkidle" });
  assert.equal(await ink.count(), 4, "Après interruption, chaque trait doit être conservé une seule fois");

  // La paume fait défiler la feuille avant que la pointe touche le papier.
  await rotate(768, 1024);
  const scroller = page.locator(".cn-scroller");
  await scroller.evaluate((el) => el.scrollTo(0, 0));
  await button("Doigt").tap();
  assert.equal(await button("Doigt").getAttribute("aria-pressed"), "false");

  // Le défilement natif a déjà pris la main quand le second doigt se pose.
  const beforeScrollPinch = await ink.count();
  await touch("Start", [360, 700]);
  await touch("Move", [360, 550]);
  await nextFrame();
  assert.ok(await scroller.evaluate((el) => el.scrollTop > 0), "Le premier doigt n'a pas fait défiler la feuille");
  const scrolled = await paper.boundingBox();
  await touch("Start", [360, 550], [460, 550]);
  await touch("Move", [300, 550], [520, 550]);
  await touch("End");
  await nextFrame();
  const pinched = await paper.boundingBox();
  const scale = pinched.width / scrolled.width;
  assert.ok(Math.abs(scale - 2.2) < 0.01, "Le pincement n'a pas pris le relais du défilement");
  const dx = pinched.x + (410 - scrolled.x) * scale - 410;
  const dy = pinched.y + (550 - scrolled.y) * scale - 550;
  assert.ok(Math.hypot(dx, dy) < 2, "Le point entre les deux doigts s'est décalé");
  assert.equal(await ink.count(), beforeScrollPinch, "Le pincement a dessiné sur la feuille");
  await scroller.evaluate((el) => el.scrollTo(0, 0));
  await touch("Start", [360, 700]);
  await touch("Move", [360, 550]);
  await nextFrame();
  assert.ok(await scroller.evaluate((el) => el.scrollTop > 0), "Le défilement reste bloqué après le pincement");
  await touch("End");
  await page.reload({ waitUntil: "networkidle" });
  await scroller.evaluate((el) => el.scrollTo(0, 0));

  await touch("Start", [505, 700]);
  await touch("Move", [505, 550]);
  await nextFrame();
  const scroll = () => scroller.evaluate((el) => el.scrollTop);
  assert.ok(await scroll() > 0, "La paume n'a pas amorcé le défilement");
  await pen("Pressed", 200, 450);
  await pen("Moved", 300, 450);
  const frozen = await scroll();
  await touch("Move", [505, 360]);
  await nextFrame();
  assert.equal(await scroll(), frozen, "La paume a déplacé le papier sous le stylet");
  await pen("Released", 420, 450);
  await touch("End");
  assert.ok((await ink.last().boundingBox()).height < 12, "Un trait horizontal s'est déformé");
  assert.equal(await scroller.evaluate((el) => getComputedStyle(el).overflowY), "auto");
  await button("Doigt").tap();

  // La main peut toucher une commande avant le stylet et se lever après.
  const countBeforePalm = await ink.count();
  for (const held of [button("Annuler"), option("Gomme")]) {
    for (const penFirst of [true, false]) {
      const rect = await held.boundingBox();
      const count = await ink.count();
      const y = 410 + 25 * (count - countBeforePalm);
      await touch("Start", [rect.x + rect.width / 2, rect.y + rect.height / 2]);
      await pen("Pressed", 220, y);
      await pen("Moved", 330, y);
      if (penFirst) await pen("Released", 465, y);
      await touch("End");
      if (!penFirst) await pen("Released", 465, y);
      await nextFrame();
      assert.equal(await ink.count(), count + 1, "La paume a annulé un trait");
      assert.equal(await option("Stylo").getAttribute("aria-checked"), "true", "La paume a changé d'outil");
    }
  }
  await page.locator(".cn-status.saved").waitFor();
  await page.reload({ waitUntil: "networkidle" });
  assert.equal(await ink.count(), countBeforePalm + 4);

  // Entre deux échantillons, la gomme traverse les quatre derniers traits.
  const last = await ink.last().boundingBox();
  const across = last.x + last.width / 2;
  await option("Gomme").tap();
  await pen("Pressed", across, last.y + 25);
  await pen("Released", across, last.y - 100);
  assert.ok(await ink.count() <= countBeforePalm, "La gomme ignore la traversée au lâcher");
  await button("Annuler").tap();
  assert.equal(await ink.count(), countBeforePalm + 4);
  await option("Stylo").tap();

  // Même en commençant sur un menu, deux doigts zooment. Un appui seul l'ouvre.
  await rotate(375, 812);
  await scroller.evaluate((el) => el.scrollTo(0, 0));
  for (const name of ["Page 1 : papier, ajouter, supprimer", "Ajouter une photo", "Autres actions"]) {
    const trigger = button(name);
    const rect = await trigger.boundingBox();
    const first = [rect.x + rect.width / 2, rect.y + rect.height / 2];
    const startWidth = (await paper.boundingBox()).width;
    await touch("Start", first);
    await nextFrame();
    assert.equal(await page.getByRole("menu").count(), 0, name);
    await touch("Start", first, [100, 375]);
    await touch("Move", first, [100 + 0.2 * (100 - first[0]), 375 + 0.2 * (375 - first[1])]);
    await touch("End");
    assert.ok((await paper.boundingBox()).width > startWidth * 1.1, name);
    assert.equal(await page.getByRole("menu").count(), 0, name);
    await button("Dézoomer").tap();
    await trigger.tap();
    await page.getByRole("menu").waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("menu").waitFor({ state: "hidden" });
  }

  await rotate(375, 812);
  await option("Texte").tap();
  await page.touchscreen.tap(60, 226);
  const text = page.getByRole("textbox", { name: "Texte", exact: true });
  await text.waitFor();
  // Réécrire après avoir vidé le champ ne doit pas fusionner l'annotation
  // et le trait précédent dans une seule étape d'annulation.
  const beforeText = await ink.count();
  await text.fill("Mur");
  await text.fill("");
  await text.fill("Porte");
  await text.press("Escape");
  await button("Annuler").tap();
  assert.equal(await ink.count(), beforeText, "Annuler le texte a aussi retiré un trait");
  assert.equal(await paper.locator(".cn-text").count(), 0, "Annuler a laissé une annotation");
  await page.touchscreen.tap(60, 226);
  await text.waitFor();
  await rotate(375, 460);
  const field = await text.boundingBox();
  assert.ok(field.y >= (await page.locator(".cn-scroller").boundingBox()).y && field.y + field.height <= 460);
  assert.ok(await text.evaluate((el) => parseFloat(getComputedStyle(el).fontSize) >= 16));

  await rotate(375, 812);
  await option("Stylo").tap();
  await option("Texte").tap();
  await page.touchscreen.tap(60, 652);
  await text.fill("Entrée\nSalon\nCuisine\nBureau\nBain");
  const bottom = await text.boundingBox();
  const sheet = await paper.boundingBox();
  assert.ok(bottom.y + bottom.height <= sheet.y + sheet.height + 1, "Texte coupé en bas de feuille");
  await option("Stylo").tap();
  await touch("Start", [180, 510]);
  await touch("Move", [240, 510]);
  await touch("End");
  const line = await ink.last().boundingBox();
  assert.ok(Math.abs(line.y + line.height / 2 - 510) < 2, "Le texte a décalé le dessin");

  await option("Gomme").tap();

  for (const [command, reverse] of [[button("Page 1 : papier, ajouter, supprimer"), false], [button("Nouvelle page"), true]]) {
    const rect = await command.boundingBox();
    const control = [rect.x + rect.width / 2, rect.y + rect.height / 2];
    const pair = (y) => reverse ? [control, [205, y]] : [[205, y], control];
    const count = await ink.count();
    await touch("Start", ...pair(510));
    await touch("Move", ...pair(470));
    await touch("End");
    assert.equal(await ink.count(), count, "La gomme a effacé pendant un pincement sur le pied de page");
    assert.ok((await paper.boundingBox()).width > sheet.width);
    await button("Dézoomer").tap();
    assert.equal(await page.locator(".cn-sheet").count(), 1);
    assert.equal(await page.getByRole("menu").count(), 0);
  }

  // Le message de perte de connexion doit laisser les outils utilisables.
  await page.locator(".cn-status.saved").waitFor();
  await page.context().setOffline(true);
  await option("Stylo").tap();
  const previous = await ink.count();
  await page.touchscreen.tap(26, 370);
  await page.locator(".cn-status.offline").waitFor();
  await button("Couleur et épaisseur").tap();
  await option("Vert").tap();
  await button("Couleur et épaisseur").tap();
  await page.context().setOffline(false);
  await page.locator(".cn-status.saved").waitFor();
  await page.reload({ waitUntil: "networkidle" });
  assert.equal(await ink.count(), previous + 1);
  const fitted = await paper.boundingBox();
  assert.ok(fitted.x >= 0 && fitted.x + fitted.width <= 375, "Le dessin est coupé à l'ouverture du carnet");
  await button("Zoomer").tap();
  assert.ok((await paper.boundingBox()).width > fitted.width);
  await button("Dézoomer").tap();
  assert.deepEqual(await paper.boundingBox(), fitted);
  await button("Modifier").tap();
  await option("Sélection").tap();
  const dot = await ink.last().boundingBox();
  await page.touchscreen.tap(dot.x + dot.width / 2, dot.y + dot.height / 2);
  const remove = await button("Retirer").boundingBox();
  assert.ok(remove.x >= 0 && remove.x + remove.width <= 375, "Action de sélection hors écran");

  await ajouterPhoto(page.locator('input[accept^="image/jpeg"]'), paper.locator(".cn-photo"), page.locator(".cn-status.saved"));
  console.log("Carnet OK · doigt, palette hors ligne, gomme, zoom, rotation, stylet et paume, sauvegarde, clavier");
}

// Sur une page dense, le repère doit garder sa couleur sous les doigts
// pendant le pincement et après le retour au dessin éditable.
async function repereSousLesDoigts(sheet, rgb) {
  await sheet.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
  await nextFrame();
  const before = await sheet.boundingBox();
  const x = Math.round(before.x + before.width / 2);
  const y = Math.round(before.y + before.width * 0.6);

  const check = async () => {
    await nextFrame();
    const clip = { x: x - 2, y: y - 2, width: 4, height: 4 };
    const pixels = await sharp(await page.screenshot({ clip })).removeAlpha().raw().toBuffer();
    assert.ok(
      pixels.every((channel, i) => Math.abs(channel - rgb[i % 3]) < 12),
      `Le repère a changé sous les doigts (${pixels.subarray(0, 3).join(", ")})`,
    );
  };

  await check();
  await touch("Start", [x - 120, y], [x + 120, y]);
  await touch("Move", [x - 144, y], [x + 144, y]);
  await check();
  assert.ok((await sheet.boundingBox()).width > before.width * 1.15);
  await touch("End");
  await check();
  await button("Dézoomer").tap();
}

async function pagePleine() {
  // Remplir une deuxième feuille du carnet de test sans simuler 5 000 appuis.
  await rotate(768, 1024);

  const request = (data) => page.evaluate(async (body) => {
    const response = await fetch(location.pathname + "/api", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    if (!response.ok) throw Error(`Préparation de la page pleine, HTTP ${response.status}`);

    return response.json();
  }, data);

  const { page: full } = await request({ intent: "add-page" });

  const items = Array.from({ length: 5000 }, (_, i) => ({
    t: "ink", tool: "pen", id: String(i), color: "#1d1d1f", size: 3,
    pts: [10 * (i % 100), 10 * Math.floor(i / 100), 0.5],
  }));

  items[0] = { ...items[0], size: 24, pts: [500, 600, 0.5] };

  const { version } = await request({ intent: "save-page", page: full.id, version: full.version, content: { v: 1, paper: "blank", items } });
  await page.reload({ waitUntil: "networkidle" });
  const sheets = page.locator(".cn-sheet-wrap");
  await sheets.nth(1).waitFor();
  const opening = await center();
  await rotate(1024, 768);
  checkCenter(opening, await center());
  await rotate(768, 1024);
  const second = sheets.nth(1);
  await repereSousLesDoigts(second, [29, 29, 31]);
  await second.tap({ position: { x: 100, y: 450 } });
  await page.getByText(/Cette page est trop chargée/).waitFor();
  assert.equal(await second.locator(".cn-ink path").count(), items.length);
  await button("Nouvelle page").tap();
  const third = sheets.nth(2);
  await third.tap({ position: { x: 100, y: 400 } });
  await page.locator(".cn-status.saved").waitFor();
  await page.reload({ waitUntil: "networkidle" });
  await third.locator(".cn-ink path").waitFor();

  // Ancien brouillon à 5 001 éléments, encore présent dans le stockage du navigateur.
  items.push({ ...items[0], id: "extra", pts: [500, 700, 0.5] });
  await page.evaluate(({ id, base, items }) => {
    localStorage.setItem("mikado-carnet-page:" + id, JSON.stringify({ base, content: { v: 1, paper: "blank", items } }));
  }, { id: full.id, base: version, items });
  await page.reload({ waitUntil: "networkidle" });
  const warning = page.getByText(/Page 2 sur cet appareil uniquement/);
  await warning.waitFor();
  assert.equal(await second.locator(".cn-ink path").count(), items.length);
  const saved = page.waitForResponse((response) => response.url().endsWith("/api") && response.ok());
  await third.tap({ position: { x: 180, y: 460 } });
  await saved;
  await option("Gomme").tap();
  // L'ancien brouillon ajoute un point au milieu de la feuille, à 500 × 700.
  const eraseExtra = async () => {
    await second.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
    await nextFrame();
    const sheet = await second.boundingBox();
    await page.touchscreen.tap(sheet.x + sheet.width / 2, sheet.y + sheet.width * 0.7);
  };

  // Interrompre la sauvegarde une fois le brouillon de nouveau trop grand.
  // Une panne de réseau ne doit pas le remettre en attente d'envoi.
  const endpoint = page.url() + "/api";
  let release;
  const delayed = new Promise((resolve) => { release = resolve; });

  await page.route(endpoint, async (route) => {
    await delayed;
    await route.fulfill({ status: 503, json: { error: "Indisponible" } });
  }, { times: 1 });
  const sending = page.waitForRequest(endpoint);
  await eraseExtra();
  await sending;
  await button("Annuler").tap();
  await warning.waitFor();
  const failure = page.waitForResponse(endpoint);
  release();
  assert.equal((await failure).status(), 503);
  await option("Stylo").tap();
  const next = page.waitForResponse(endpoint);
  await third.tap({ position: { x: 250, y: 460 } });
  assert.equal((await next).status(), 200);
  await option("Gomme").tap();
  await eraseExtra();
  await page.locator(".cn-status.saved").waitFor();
  await button("Annuler").tap();
  await warning.waitFor();
  await button("Rétablir").tap();
  await page.locator(".cn-status.saved").waitFor();
  await page.reload({ waitUntil: "networkidle" });
  await third.locator(".cn-ink path").nth(2).waitFor();
  assert.equal(await second.locator(".cn-ink path").count(), 5000);
  console.log("Page pleine OK · récupération du brouillon et sauvegarde des deux pages après réouverture");

  // Le surligneur jaune doit encore laisser transparaître le bleu de la photo.
  const buffer = await sharp({ create: { width: 64, height: 64, channels: 3, background: "#22519a" } }).png().toBuffer();

  const upload = await page.request.post(page.url() + "/api", {
    multipart: { intent: "upload", file: { name: "bleu.png", mimeType: "image/png", buffer } },
    headers: { origin: base.origin },
  });

  assert.ok(upload.ok(), `Ajout de la photo, HTTP ${upload.status()}`);
  const { file } = await upload.json();
  const { page: annotated } = await request({ intent: "add-page" });
  const photo = { t: "photo", id: "bleu", file: file.id, x: 400, y: 500, w: 200, h: 200 };
  const marker = { ...items[0], tool: "marker", color: "#ffd84d" };
  const content = { v: 1, paper: "blank", items: [photo, marker, ...items.slice(1, 900)] };
  await request({ intent: "save-page", page: annotated.id, version: annotated.version, content });
  await page.reload({ waitUntil: "networkidle" });
  await sheets.last().locator("img").evaluate((img) => img.decode());
  await repereSousLesDoigts(sheets.last(), [34, 76, 106]);
  await repereSousLesDoigts(second, [29, 29, 31]);
  console.log("Photo OK · couleur du surligneur pendant le pincement");
}

async function brouillonsCarnet() {
  await rotate(375, 812);
  await page.goto("/app/carnets", { waitUntil: "networkidle" });
  await page.evaluate(() => localStorage.setItem("mikado-carnet-doigt", "oui"));
  await page.locator("button[value=create]").first().tap();
  await button("Nouvelle page").tap();
  const sheets = page.locator(".cn-sheet-wrap");
  await sheets.nth(1).waitFor();
  await page.reload({ waitUntil: "networkidle" });
  const endpoint = page.url() + "/api";
  const draw = (n, x) => sheets.nth(n).tap({ position: { x, y: 180 } });
  const copy = button("Conserver les deux versions");
  const loseReply = async (route) => {
    const reply = await route.fetch();
    if (!reply.ok()) return route.fulfill({ response: reply });
    await route.abort("failed");
  };

  // Le serveur a enregistré le premier trait, le téléphone a perdu la
  // réponse. Le deuxième trait est donc envoyé avec une ancienne version.
  await page.route(endpoint, loseReply, { times: 1 });
  await draw(0, 60);
  await page.locator(".cn-status.offline").waitFor();
  const conflict = page.waitForResponse(endpoint);
  await draw(0, 130);
  assert.equal((await conflict).status(), 409);
  await copy.waitFor();
  const other = page.waitForResponse(endpoint);
  await draw(1, 200);
  assert.equal((await other).status(), 200, "Le conflit bloque la deuxième page");
  await page.reload({ waitUntil: "networkidle" });
  await copy.waitFor();
  assert.equal(await ink.count(), 2, "Le brouillon a perdu un trait à la réouverture");

  // Une création refusée garde le brouillon. Une réponse perdue après
  // insertion ne crée pas une deuxième copie à la tentative suivante.
  await page.route(endpoint, (route) => route.fulfill({ status: 503, json: { error: "Indisponible" } }), { times: 1 });
  await copy.tap();
  await page.locator(".cn-notice", { hasText: "Indisponible" }).waitFor();
  await page.reload({ waitUntil: "networkidle" });
  await copy.waitFor();
  await page.route(endpoint, loseReply, { times: 1 });
  await copy.tap();
  await page.locator(".cn-notice", { hasText: "Connexion interrompue" }).waitFor();
  await button("Modifier").tap();
  await draw(0, 170);
  await page.reload({ waitUntil: "networkidle" });
  await page.locator(".cn-status.saved").waitFor();
  await rotate(768, 1024);
  await page.reload({ waitUntil: "networkidle" });
  const counts = () => sheets.evaluateAll((all) => all.map((sheet) => sheet.querySelectorAll(".cn-ink path").length));
  assert.deepEqual(await counts(), [1, 3, 1], "Une réponse perdue a dupliqué la copie ou égaré le troisième trait");

  // Sans stockage local, garder un avertissement jusqu'à la confirmation
  // du serveur. Le rechargement rétablit le prototype du navigateur.
  await page.evaluate(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith("mikado-carnet-page:")) throw new DOMException("Quota", "QuotaExceededError");
      write.call(this, key, value);
    };
  });
  await page.context().setOffline(true);
  const failed = page.waitForEvent("requestfailed", (request) => request.url() === endpoint);
  await draw(0, 270);
  await failed;
  await page.locator(".cn-status.error", { hasText: "non enregistrée sur cet appareil" }).waitFor();
  await page.getByRole("link", { name: "Retour aux carnets" }).tap();
  await button("Quitter").waitFor();
  await page.locator('[role="dialog"], [role="alertdialog"]').getByRole("button", { name: "Annuler" }).tap();
  assert.deepEqual(await counts(), [2, 3, 1], "Le retour a perdu le brouillon en mémoire");
  await page.context().setOffline(false);
  await page.locator(".cn-status.saved").waitFor();
  await page.reload({ waitUntil: "networkidle" });
  assert.deepEqual(await counts(), [2, 3, 1], "Le réseau doit reprendre le trait resté en mémoire");

  // Sur une liaison lente, la copie peut arriver pendant que l'architecte
  // annote son plan. Le texte en cours et le geste suivant restent sur la copie.
  await page.route(endpoint, loseReply, { times: 1 });
  await draw(0, 100);
  await page.locator(".cn-status.offline").waitFor();
  await draw(0, 150);
  await copy.waitFor();
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  await page.route(endpoint, async (route) => {
    const response = await route.fetch();
    await held;
    await route.fulfill({ response });
  }, { times: 1 });
  await copy.tap();
  await option("Texte").tap();
  await sheets.first().tap({ position: { x: 120, y: 210 } });
  const editor = page.getByRole("textbox", { name: "Texte", exact: true });
  await editor.fill("Mur");
  const top = (await sheets.first().boundingBox()).y;
  release();
  await sheets.nth(3).waitFor();
  assert.ok(Math.abs((await sheets.nth(1).boundingBox()).y - top) < 2, "La copie a glissé sous le clavier");
  assert.ok(await editor.evaluate((el) => el === document.activeElement), "Le clavier a perdu la saisie");
  await editor.fill("Mur 225 cm");
  await page.locator(".cn-status.saved").waitFor();
  await page.reload({ waitUntil: "networkidle" });
  assert.deepEqual(await sheets.evaluateAll((all) => all.map((s) => s.querySelector(".cn-text")?.textContent ?? "")),
    ["", "Mur 225 cm", "", ""], "Le texte en cours manque ou se trouve sur la mauvaise page");
  console.log("Brouillons OK · réponses perdues, conflit, copie unique et stockage saturé");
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
  await pagePleine();
  await brouillonsCarnet();
  await planche();
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
