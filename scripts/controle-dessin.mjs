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
const paper = page.locator(".cn-sheet").first();
const ink = page.locator(".cn-ink path");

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

async function carnet() {
  await page.goto("/app/carnets", { waitUntil: "networkidle" });
  await page.locator("button[value=create]").first().tap();
  await button("Stylo").waitFor();
  const initial = await paper.boundingBox();
  await button("Couleur et épaisseur").tap();
  await button("Bleu").tap();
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
  await button("Gomme").tap();
  const width = (await paper.boundingBox()).width;
  await touch("Start", [225, 450], [365, 450]);
  await touch("Move", [150, 450], [365, 450]);
  await touch("End");
  assert.ok((await paper.boundingBox()).width > width * 1.4, "Pincement avec le doigt dans la marge");
  assert.equal(await ink.count(), 1);
  await button("Annuler").tap();
  assert.equal(await ink.count(), 0);
  await rotate(768, 1024);
  await button("Stylo").tap();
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
  await button("Gomme").tap();
  await page.touchscreen.tap(placed.x + 1, placed.y + placed.height / 2);
  assert.equal(await ink.count(), 0);
  await button("Annuler").tap();
  assert.equal(await ink.count(), 1);

  // L'enregistrement de l'annulation part alors que l'on tient le trait.
  // Un deuxième doigt annule ce déplacement avant le lâcher.
  await button("Sélection").tap();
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

  await rotate(375, 812);
  await button("Texte").tap();
  await page.touchscreen.tap(60, 226);
  const text = page.getByRole("textbox", { name: "Texte", exact: true });
  await text.waitFor();
  await rotate(375, 460);
  const field = await text.boundingBox();
  assert.ok(field.y >= (await page.locator(".cn-scroller").boundingBox()).y && field.y + field.height <= 460);
  assert.ok(await text.evaluate((el) => parseFloat(getComputedStyle(el).fontSize) >= 16));

  await rotate(375, 812);
  await button("Stylo").tap();
  await button("Texte").tap();
  await page.touchscreen.tap(60, 652);
  await text.fill("Entrée\nSalon\nCuisine\nBureau\nBain");
  const bottom = await text.boundingBox();
  const sheet = await paper.boundingBox();
  assert.ok(bottom.y + bottom.height <= sheet.y + sheet.height + 1, "Texte coupé en bas de feuille");
  await button("Stylo").tap();
  await touch("Start", [180, 510]);
  await touch("Move", [240, 510]);
  await touch("End");
  const line = await ink.last().boundingBox();
  assert.ok(Math.abs(line.y + line.height / 2 - 510) < 2, "Le texte a décalé le dessin");

  await button("Gomme").tap();

  for (const [command, reverse] of [[page.locator(".cn-page-menu summary"), false], [button("Nouvelle page"), true]]) {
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
    assert.equal(await page.locator(".cn-page-menu[open]").count(), 0);
  }

  // Le message de perte de connexion doit laisser les outils utilisables.
  await page.locator(".cn-status.saved").waitFor();
  await page.context().setOffline(true);
  await button("Stylo").tap();
  const previous = await ink.count();
  await page.touchscreen.tap(26, 370);
  await page.locator(".cn-status.offline").waitFor();
  await button("Couleur et épaisseur").tap();
  await button("Vert").tap();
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
  await button("Sélection").tap();
  const dot = await ink.last().boundingBox();
  await page.touchscreen.tap(dot.x + dot.width / 2, dot.y + dot.height / 2);
  const remove = await button("Retirer").boundingBox();
  assert.ok(remove.x >= 0 && remove.x + remove.width <= 375, "Action de sélection hors écran");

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
  await button("Gomme").tap();
  const extra = second.locator(".cn-ink path").last();
  await second.scrollIntoViewIfNeeded();
  await extra.scrollIntoViewIfNeeded();
  const mark = await extra.boundingBox();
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
  await page.touchscreen.tap(mark.x + mark.width / 2, mark.y + mark.height / 2);
  await sending;
  await button("Annuler").tap();
  await warning.waitFor();
  const failure = page.waitForResponse(endpoint);
  release();
  assert.equal((await failure).status(), 503);
  await button("Stylo").tap();
  const next = page.waitForResponse(endpoint);
  await third.tap({ position: { x: 250, y: 460 } });
  assert.equal((await next).status(), 200);
  await button("Gomme").tap();
  await second.scrollIntoViewIfNeeded();
  await extra.scrollIntoViewIfNeeded();
  const again = await extra.boundingBox();
  await page.touchscreen.tap(again.x + again.width / 2, again.y + again.height / 2);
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

async function planche() {
  await page.goto("/app/devis", { waitUntil: "networkidle" });
  const href = await page.locator('a[href^="/app/quotes/"]').first().getAttribute("href");
  assert.match(href, /^\/app\/quotes\/\d+$/);
  await page.goto(href + "/moodboard", { waitUntil: "networkidle" });
  const board = page.locator(".mbe-board");
  const photos = board.locator(".mood-photo");
  await photos.nth(1).waitFor();
  await rotate(390, 844);

  if (await page.locator(".mbe-library-closed").count()) await page.locator(".mbe-library-close").tap();

  for (const [w, h] of [[480, 320], [568, 320], [844, 390], [932, 430], [768, 1024]]) {
    await rotate(w, h);
    const r = await board.boundingBox();
    assert.ok(r && r.width >= 190 && r.height >= 100 && r.y + r.height <= h, `Planche inaccessible à ${w} × ${h}`);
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
  console.log("Planche OK · rotation du téléphone et de la tablette, déplacement avec un deuxième contact");
}

try {
  await carnet();
  await pagePleine();
  await planche();
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
