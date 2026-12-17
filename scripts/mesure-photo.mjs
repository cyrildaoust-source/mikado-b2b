import { createHash } from "node:crypto";
import sharp from "sharp";

// Une vignette de grille et le SVG embarqué de la fiche doivent pointer
// vers la même photo Shopify simulée, quelle que soit la taille demandée.
export function remplacerPhotosDemo(body, url) {
  const photos = /data:image\/svg\+xml;charset=utf-8,[^"\\\s]*%3C%2Fsvg%3E|\/demo\/illustrations\/([0-9a-f]{20})\.svg/g;
  return body.replace(photos, (source, hash) =>
    url(hash ?? createHash("sha256").update(source).digest("hex").slice(0, 20)));
}

// Une image en object-fit: contain peut rétrécir alors que son cadre s’élargit.
export async function largeurPhoto(image) {
  return image.evaluate(async (img) => {
    await img.decode();
    const r = img.getBoundingClientRect();
    return Math.min(r.width, r.height * img.naturalWidth / img.naturalHeight);
  });
}

export async function mesurePhotoPaysage(page) {
  const ouvrir = page.locator(".product-photo-open");
  await ouvrir.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
  const fiche = await largeurPhoto(ouvrir.locator("img"));
  const bouton = await ouvrir.boundingBox();
  const y = await page.evaluate(() => scrollY);
  const { width, height } = page.viewportSize();
  // Le tap sur un locator peut lui-même faire défiler la fiche avant le geste.
  const toucherPhoto = () => page.touchscreen.tap(bouton.x + bouton.width / 2, bouton.y + bouton.height / 2);
  await toucherPhoto();
  const viewer = page.getByRole("dialog");
  const image = viewer.locator(".photo-viewer-stage img");
  const agrandie = await largeurPhoto(image);
  // Sur téléphone, gagner seulement quelques pixels reste imperceptible.
  if (agrandie < fiche * 1.15)
    throw new Error(`« Agrandir » en paysage passe de ${Math.round(fiche)} à ${Math.round(agrandie)} px`);

  const entiere = () => image.evaluate((img) => {
    const r = img.getBoundingClientRect();
    const cadre = img.closest(".photo-viewer-scroll").getBoundingClientRect();
    const w = Math.min(r.width, r.height * img.naturalWidth / img.naturalHeight);
    const h = Math.min(r.height, r.width * img.naturalHeight / img.naturalWidth);
    const gauche = r.x + (r.width - w) / 2;
    const haut = r.y + (r.height - h) / 2;
    return gauche >= cadre.left - 1 && gauche + w <= cadre.right + 1
      && haut >= cadre.top - 1 && haut + h <= cadre.bottom + 1;
  });
  if (!(await entiere())) {
    await viewer.getByRole("button", { name: /^(Dézoomer|Zoom out|Uitzoomen)$/ }).tap();
    if (!(await entiere())) throw new Error("photo encore coupée après dézoom");
    await viewer.getByRole("button", { name: /^(Zoomer|Zoom in|Inzoomen)$/ }).tap();
    if (Math.abs(await largeurPhoto(image) - agrandie) > 2)
      throw new Error("taille de la photo perdue au second zoom");
  }
  await page.keyboard.press("Escape");
  await viewer.waitFor({ state: "hidden" });
  if (Math.abs(await page.evaluate(() => scrollY) - y) > 2)
    throw new Error("la fiche a défilé sous la visionneuse");

  // Au retour en portrait, le nom du produit ne doit pas chasser la photo.
  await toucherPhoto();
  await viewer.waitFor();
  for (const h of [410, width]) {
    await page.setViewportSize({ width: height, height: h });
    const scene = await viewer.locator(".photo-viewer-stage").boundingBox();
    if (!scene || scene.height < h / 3)
      throw new Error(`photo masquée par les commandes après rotation (${height} × ${h})`);
  }
  await page.keyboard.press("Escape");
  await viewer.waitFor({ state: "hidden" });
  if ((await ouvrir.boundingBox()).width > (await page.locator(".product-photo").boundingBox()).width + 2)
    throw new Error("la photo dépasse du cadre au retour en portrait");
}

// La même mire en vert puis en magenta permet de vérifier que les deux
// images se sont effectivement succédé et de comparer leurs bords à l'écran.
async function cadre(page, photo, grande) {
  const clip = await photo.boundingBox();
  const png = await page.screenshot({ clip, animations: "allow" });
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });

  let gauche = info.width,
    haut = info.height,
    droite = -1,
    bas = -1;

  for (let i = 0; i < data.length; i += 3) {
    const r = data[i],
      v = data[i + 1],
      b = data[i + 2];

    if (grande ? r < 200 || b < 200 || v > 30 : v < 200 || r > 30 || b > 30) continue;

    const x = (i / 3) % info.width,
      y = Math.floor(i / 3 / info.width);

    gauche = Math.min(gauche, x);
    haut = Math.min(haut, y);
    droite = Math.max(droite, x);
    bas = Math.max(bas, y);
  }

  if (droite <= gauche || bas <= haut)
    throw new Error(grande ? "grande photo absente" : "photo d'attente absente");

  return [clip.x + gauche, clip.y + haut, clip.x + droite, clip.y + bas];
}

// Les deux résolutions d'une photo 3:2 peuvent avoir des proportions
// légèrement différentes après arrondi au pixel.
function mire(width, couleur) {
  const height = Math.round(width * 2 / 3);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="${couleur}"/></svg>`;
}

// La HD et l'aperçu ont des couleurs distinctes. Si la fiche n'a pas chargé,
// la visionneuse démarre avec la miniature verte de la carte.
async function verifierZoom(page, photo, panne) {
  const ficheChargee = panne !== "fiche";
  let liberer;
  const attente = new Promise((ok) => { liberer = ok; });
  const hd = (url) => url.hostname === "cdn.shopify.com" && url.searchParams.get("width") === "2000";
  const reponse = async (route) => {
    await attente;
    if (panne === "hd") return route.abort("failed");
    await route.fulfill({
      contentType: "image/svg+xml",
      body: mire(2000, ficheChargee ? "lime" : "magenta"),
    });
  };
  await page.route(hd, reponse);
  try {
    await Promise.all([page.waitForRequest((req) => hd(new URL(req.url()))), photo.click()]);
    const scene = page.locator(".photo-viewer-stage");
    await scene.waitFor();
    await page.locator(".photo-viewer[open]").evaluate((d) => Promise.allSettled(d.getAnimations().map((a) => a.finished)));
    const avant = await cadre(page, scene, ficheChargee);
    if (!ficheChargee) {
      const largeur = await photo.evaluate((el) => el.clientWidth - 2 * parseFloat(getComputedStyle(el).paddingLeft));
      if (avant[2] - avant[0] <= largeur)
        throw new Error("la miniature rétrécit dans la visionneuse en cas de panne");
    }
    liberer();
    await page.waitForLoadState("networkidle");
    const apres = await cadre(page, scene, panne === "hd" || !ficheChargee);
    if (apres.some((bord, i) => Math.abs(bord - avant[i]) > 2))
      throw new Error("la photo agrandie change de cadre au chargement");
    await page.keyboard.press("Escape");
    await scene.waitFor({ state: "hidden" });
  } finally {
    liberer();
    await page.unroute(hd, reponse);
  }
}

export async function mesurePhoto(browser, base, w, panne = false) {
  const page = await browser.newPage({
    locale: "fr-BE",
    hasTouch: w < 700,
    isMobile: w < 700,
    viewport: { width: w, height: w < 700 ? 780 : 900 },
  });

  page.setDefaultTimeout(10000);
  let liberer, carte;

  const attente = new Promise((resolve) => {
    liberer = resolve;
  });

  try {
    // Les SVG de démo intégrés au document ne peuvent pas être ralentis.
    // Leur donner une URL Shopify distincte permet au navigateur de choisir
    // lui-même les tailles de la carte et de la fiche.
    await page.route(/\/app\/catalogue.*\.data(\?|$)/, async (route) => {
      const response = await route.fetch();

      const body = remplacerPhotosDemo(
        await response.text(),
        (id) => `https://cdn.shopify.com/mesure/${id}.svg`,
      );

      await route.fulfill({ response, body });
    });
    await page.route("https://cdn.shopify.com/mesure/*", async (route) => {
      const grande = carte && route.request().url() !== carte;

      if (grande) {
        await attente;
        if (panne) return route.abort("failed");
      }
      await route.fulfill({
        contentType: "image/svg+xml",
        body: mire(700, grande ? "magenta" : "lime"),
      });
    });
    await page.goto(base + "/app", { waitUntil: "networkidle" });
    const menu = page.locator(".pro-nav-toggle");

    if (await menu.isVisible()) await menu.click();
    await page.locator('a[href="/app/catalogue"]:visible').first().click();
    const lien = page.locator('a[href^="/app/catalogue/"]:visible').first();
    carte = await lien.locator("img").evaluate(async (img) => {
      await img.decode();

      return img.currentSrc;
    });
    await lien.click();
    const photo = page.getByRole("button", { name: /^Agrandir la photo/ });
    await photo.waitFor();
    // Le navigateur peut encore dessiner la carte en surimpression.
    await page.waitForFunction(() => !document.documentElement.matches(":active-view-transition"));
    await page.mouse.move(1, 1);
    // Suivre également les images intermédiaires, même si une transition
    // se termine exactement à son point de départ avant la seconde capture.
    const watch = await photo.locator("img").evaluateHandle((img) => {
      const first = img.getBoundingClientRect();
      let frame, peak = 0;
      const measure = () => {
        const rect = img.getBoundingClientRect();
        if (rect.width && rect.height && first.width && first.height)
          for (const edge of ["left", "right", "top", "bottom"])
            peak = Math.max(peak, Math.abs(rect[edge] - first[edge]));
      };
      const sample = () => {
        measure();
        frame = requestAnimationFrame(sample);
      };
      // Le texte alternatif peut changer le cadre avant que React masque
      // l'image en erreur, entre deux rafraîchissements.
      img.addEventListener("error", measure, true);
      sample();
      return () => {
        cancelAnimationFrame(frame);
        img.removeEventListener("error", measure, true);
        return Math.round(peak);
      };
    });
    const avant = await cadre(page, photo, false);
    await photo.hover();
    const survol = await cadre(page, photo, false);
    if (survol.some((bord, i) => Math.abs(bord - avant[i]) > 2))
      throw new Error("la photo d'attente se déplace sous le pointeur");
    liberer();
    await page.waitForLoadState("networkidle");
    if (panne) {
      const failed = await photo.locator("img").evaluate((img) => img.complete && !img.naturalWidth);
      if (!failed) throw new Error("échec réseau non reproduit");
    }
    const apres = await cadre(page, photo, !panne);
    const pic = await watch.evaluate((stop) => stop());
    await watch.dispose();
    const ecart = Math.max(pic, ...avant.map((bord, i) => Math.abs(bord - apres[i])));

    if (ecart > 2) throw new Error(`la photo se déplace de ${ecart}px à son chargement`);
    if (panne) {
      await page.setViewportSize({ width: 844, height: 344 });
      await verifierZoom(page, photo, "fiche");
    } else {
      await verifierZoom(page, photo, "hd");
      if (w < 700) await page.setViewportSize({ width: 844, height: 374 });
      await verifierZoom(page, photo);
    }
  } finally {
    liberer();
    await page.close();
  }
}
