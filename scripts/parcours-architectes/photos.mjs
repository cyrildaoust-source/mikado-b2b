import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { ouvrir } from "./ouvrir.mjs";
import { largeurPhoto } from "../mesure-photo.mjs";

async function verifierDetail(page, session) {
  const ouvrir = page.locator(".product-photo-open");
  const action = (el) => session ? el.tap() : el.click();
  const fiche = await largeurPhoto(ouvrir.locator("img"));
  await action(ouvrir);
  const scene = page.locator(".photo-viewer-scroll");
  const image = scene.locator("img");
  const initiale = await largeurPhoto(image);
  assert.ok(initiale >= fiche * 1.15, `largeur de ${fiche} à ${initiale}`);
  const cadre = await scene.boundingBox();
  const x = Math.round(cadre.x + cadre.width / 2);
  const y = Math.round(cadre.y + cadre.height / 2);
  const position = () => scene.evaluate((el) => [el.scrollLeft, el.scrollTop]);
  const debut = await position();
  const zoom = async (niveau) => {
    const bouton = page.getByRole("button", { name: `Zoom ×${niveau}`, exact: true });
    await action(bouton);
    await bouton.waitFor({ state: "hidden" });
  };
  const geste = (type, ...points) => session.send("Input.dispatchTouchEvent", {
    type, touchPoints: points.map(([x, y], i) => ({ x, y, id: i + 1 })),
  });
  await zoom(2);
  assert.ok(Math.abs(await largeurPhoto(image) - 2 * initiale) <= 2, "largeur doublée");
  const avant = await position();
  if (session) {
    await geste("touchStart", [x, y]);
    await geste("touchMove", [x - 30, y - 20]);
    await geste("touchMove", [x - 60, y - 40]);
    await geste("touchEnd");
  } else {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 60, y - 40, { steps: 5 });
    await page.mouse.up();
  }
  const apres = await position();
  assert.ok(apres[0] - avant[0] >= 55 && apres[1] - avant[1] >= 35, "déplacement dans les deux axes");
  await zoom(1);
  assert.deepEqual(await position(), debut);
  if (session) {
    // Pincer hors du centre de la photo. Le point visé doit rester sous les doigts.
    const milieu = x + 24;
    const doigts = (d) => [[milieu - d, y], [milieu + d, y]];
    await geste("touchStart", ...doigts(32));
    for (const d of [40, 48, 56, 64]) await geste("touchMove", ...doigts(d));
    await geste("touchEnd");
    assert.ok(Math.abs(await largeurPhoto(image) - 2 * initiale) <= 2, "pincement à ×2");
    const rect = await image.boundingBox();
    assert.ok(Math.abs(rect.x + rect.width / 2 - (x - 24)) <= 2, "point visé conservé");
    assert.equal(await page.evaluate(() => visualViewport.scale), 1);
    await zoom(1);
    assert.deepEqual(await position(), debut);
    await action(page.getByRole("button", { name: "Dézoomer" }));
    await page.getByRole("button", { name: "Zoomer", exact: true }).waitFor();
    assert.ok(await scene.evaluate((el) => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight),
      "toute la photo est accessible");
    await action(page.getByRole("button", { name: "Zoomer", exact: true }));
    await page.getByRole("button", { name: "Dézoomer" }).waitFor();
    assert.deepEqual(await position(), debut);
  }
  await action(page.getByRole("button", { name: "Fermer", exact: true }));
  await scene.waitFor({ state: "hidden" });
}

export default async function photos(browser, base) {
  const page = await ouvrir(browser, base, "/app/catalogue/201", { width: 568, height: 320 });
  try {
    await page.locator(".product-photo-open").tap();
    const scene = page.locator(".photo-viewer-scroll");
    await scene.waitFor();
    const session = await page.context().newCDPSession(page);
    const toucher = (type, x) => session.send("Input.dispatchTouchEvent", {
      type, touchPoints: x ? [{ x, y: 145, id: 1 }] : [],
    });
    await toucher("touchStart", 430);
    for (const x of [386, 342, 298, 254, 210]) await toucher("touchMove", x);
    await toucher("touchEnd");
    await page.getByText("2 / 2", { exact: true }).waitFor();
    // Interrompre la transition d’arrivée par une seconde touche.
    await page.touchscreen.tap(275, 158);
    await scene.evaluate((el) => Promise.allSettled(el.getAnimations({ subtree: true }).map((a) => a.finished)));
    const verifierCentrage = async (etape) => {
      const ecart = await scene.evaluate((el) => {
        const photo = el.querySelector("img").getBoundingClientRect();
        const cadre = el.getBoundingClientRect();
        return photo.x + photo.width / 2 - cadre.x - cadre.width / 2;
      });
      assert.ok(Math.abs(ecart) <= 1, `photo décalée de ${ecart}px après ${etape}`);
    };
    const redimensionner = async (width, height) => {
      await page.setViewportSize({ width, height });
      // Le ResizeObserver recadre la photo après le premier rappel d'animation.
      await scene.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
    };
    await verifierCentrage("le second toucher");
    await scene.evaluate((el) => { el.scrollTop = el.scrollHeight; });
    await redimensionner(568, 322);
    assert.ok(await scene.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight <= 2));
    await redimensionner(320, 568);
    await verifierCentrage("la rotation en portrait");
    await page.keyboard.press("Escape");
    await scene.waitFor({ state: "hidden" });
    for (const [width, height] of [[320, 568], [375, 780], [390, 664], [390, 844], [568, 320], [844, 390]]) {
      await page.setViewportSize({ width, height });
      await verifierDetail(page, session);
    }
  } finally { await page.close(); }

  const bureau = await ouvrir(browser, base, "/app/catalogue/201", { width: 1024, height: 768 });
  try { await verifierDetail(bureau); } finally { await bureau.close(); }

  // Les URL simulées donnent une résolution mesurable à chaque photo de démo.
  for (const panne of ["carte", "fiche", "zoom"]) {
    const carte = panne === "carte";
    const cible = carte ? 1 : 2;
    const largeur = panne === "zoom" ? 700 : 160;
    const fiche = await ouvrir(browser, base, "/app/catalogue");
    try {
      const ids = new Map();
      const simulerPhotos = async (route) => {
        const response = await route.fetch();
        const photos = /data:image\/svg\+xml;charset=utf-8,[^"\\\s]*%3C%2Fsvg%3E|\/demo\/illustrations\/[0-9a-f]{20}\.svg/g;
        const body = (await response.text()).replace(photos, (source) => {
          // La vignette externe et le SVG embarqué de la fiche ont la même identité.
          const key = source.startsWith("data:") ? createHash("sha256").update(source).digest("hex").slice(0, 20)
            : source.split("/").pop().slice(0, -4);
          if (!ids.has(key)) ids.set(key, ids.size + 1);
          return `https://cdn.shopify.com/test/${ids.get(key)}.svg`;
        });
        await route.fulfill({ response, body });
      };
      await fiche.route("**/app/catalogue/201.data*", simulerPhotos);
      await fiche.route("https://cdn.shopify.com/test/*", (route) => {
        const url = new URL(route.request().url());
        const w = Number(url.searchParams.get("width"));
        if (url.pathname === `/test/${cible}.svg` && w > largeur) return route.abort();
        return route.fulfill({ contentType: "image/svg+xml",
          body: `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${Math.round(w * 2 / 3)}"><rect width="100%" height="100%" fill="lime"/></svg>` });
      });
      if (carte) {
        await fiche.route("**/app/catalogue", simulerPhotos);
        await fiche.reload({ waitUntil: "networkidle" });
      }
      // La simulation intercepte la requête .data de la navigation React.
      // Un clic avant l'hydratation demanderait directement la page HTML.
      await fiche.waitForFunction(() => document.documentElement.classList.contains("menus-places"));
      const produit = fiche.locator('a.catalogue-card[href^="/app/catalogue/201"]').first();
      if (carte) assert.ok(await produit.locator("img").evaluate((img) => img.complete && !img.naturalWidth));
      await produit.click();
      await fiche.locator(".product-thumbs img").nth(cible - 1).evaluate((img) => img.decode());
      if (panne === "fiche") await fiche.locator(".product-thumbs button").nth(1).click();
      await fiche.locator(".product-photo-open").click();
      if (panne === "zoom") await fiche.locator(".photo-viewer-nav.next").click();
      const image = fiche.locator(".photo-viewer-stage img");
      await fiche.waitForFunction((width) => {
        const img = document.querySelector(".photo-viewer-stage img");
        return img?.complete && img.naturalWidth === width;
      }, largeur);
      assert.deepEqual(await image.evaluate((img) => [new URL(img.currentSrc).pathname, img.naturalWidth]),
        [`/test/${cible}.svg`, largeur]);
    } finally { await fiche.close(); }
  }
}
