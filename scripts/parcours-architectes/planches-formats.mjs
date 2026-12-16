import assert from "node:assert/strict";
import { ouvrir } from "./ouvrir.mjs";

const chemin = "/app/quotes/3/moodboard";
const bouton = (page, name) => page.getByRole("button", { name, exact: true });

async function positions(page) {
  return page.evaluate(async () => {
    await document.fonts.ready;

    return [".mbe-stage", ".mbe-board", ".mbe-pages"].map((selecteur) => {
      const { x, y, width, height } = document.querySelector(selecteur).getBoundingClientRect();

      return [selecteur, x, y, width, height];
    });
  });
}

// Laisser s'afficher la réponse HTML avec ses styles et polices mais retenir
// les modules. Le premier tracé reste mesurable même sur une machine rapide.
async function rechargerSansSaut(page, ouverte, aide) {
  const attente = Promise.withResolvers();

  const retenir = async (route) => {
    if (route.request().resourceType() === "script") await attente.promise;
    await route.fallback();
  };

  await page.route("**/*", retenir);
  let avant;

  try {
    await page.reload({ waitUntil: "commit" });
    await page.locator(".mbe-pages").waitFor();
    avant = await positions(page);
  } finally {
    attente.resolve();
  }

  await page.locator("html.menus-places").waitFor();
  await page.waitForLoadState("networkidle");
  await page.unroute("**/*", retenir);
  assert.deepEqual(await positions(page), avant, "La planche ou ses commandes ont bougé au chargement");
  assert.equal(await page.locator(".mbe-library-edge").getAttribute("aria-expanded"), String(ouverte));
  assert.equal(await page.locator(".mbe-library").isVisible(), ouverte);
  assert.equal(await page.locator(".mbe-hint").isVisible(), aide);
}

async function stabilite(browser, base, width, height, mobile) {
  const page = await ouvrir(browser, base, chemin, { width, height, mobile });

  try {
    await rechargerSansSaut(page, !mobile, true);
    const avecAide = await positions(page);
    await bouton(page, "Compris").click();
    assert.deepEqual(await positions(page), avecAide, "Fermer l’aide déplace les pages");
    await page.locator(".mbe-library-edge").click();
    await rechargerSansSaut(page, mobile, false);
  } finally {
    await page.close();
  }
}

// Vérifier ce que le doigt peut atteindre, y compris si un volet recouvre
// une planche qui garde ses dimensions dans le DOM.
async function surface(page, cible) {
  const mesure = await cible.evaluate((texte) => {
    const planche = texte.closest(".mbe-board");
    const r = planche.getBoundingClientRect();
    const t = texte.getBoundingClientRect();

    const centrale = [-65, 65].every((x) => [-43, 43].every((y) =>
      planche.contains(document.elementFromPoint(r.left + r.width / 2 + x, r.top + r.height / 2 + y)),
    ));

    const lisible = texte.contains(document.elementFromPoint(t.left + 2, t.top + 2));

    return { width: r.width, height: r.height, centrale, lisible };
  });

  assert.ok(mesure.width >= 132 && mesure.height >= 88 && mesure.centrale && mesure.lisible,
    JSON.stringify({ format: page.viewportSize(), ...mesure }));
}

async function paysage(browser, base, width, height) {
  const format = { width, height, mobile: true };
  const page = await ouvrir(browser, base, chemin, format);

  try {
    const menu = page.getByRole("button", { name: /^Pièce : / });
    const nom = await menu.locator(".mbe-room-current").innerText();

    for (const ouvrirMenu of [() => menu.tap(), () => menu.press("Enter")]) {
      await ouvrirMenu();
      const active = page.getByRole("menuitemradio", { checked: true });
      await active.tap({ trial: true });
      assert.equal(await active.innerText(), nom);
      assert.ok(await active.evaluate((el) => {
        const zone = el.parentElement.getBoundingClientRect();
        const titre = document.createRange();
        titre.selectNodeContents(el);

        return [...titre.getClientRects()].every((r) =>
          r.left >= zone.left && r.right <= zone.right && r.top >= zone.top && r.bottom <= zone.bottom &&
          el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)));
      }), "Le menu doit afficher le nom entier de la pièce");
      await page.keyboard.press("Escape");
      await active.waitFor({ state: "hidden" });
    }

    const actions = bouton(page, "Actions de la page");
    await actions.tap();
    await page.getByRole("menuitem", { name: "Dupliquer la page" }).waitFor();
    await page.keyboard.press("Escape");
    // Radix rend le focus au bouton après la fermeture animée du menu.
    await actions.and(page.locator(":focus")).waitFor();
    const note = `Noyer ${width}`;
    await bouton(page, "Texte").tap();
    const champ = page.locator(".mbe-board textarea");
    await champ.fill(note);
    await surface(page, champ);
    await page.setViewportSize({ width: height, height: width });
    await surface(page, champ);
    await page.setViewportSize({ width, height });
    await surface(page, champ);
    await champ.press("Escape");
    await page.locator(".mbe-status.saved").waitFor();
    const texte = page.locator(".mbe-board .mood-item").filter({ hasText: note });
    await surface(page, texte);
    await page.reload({ waitUntil: "networkidle" });
    await surface(page, texte);
    await page.locator(".mbe-library-close").tap();
    await surface(page, texte);
    await page.reload({ waitUntil: "networkidle" });
    await surface(page, texte);
    await page.locator(".mbe-library-edge").tap();
    await surface(page, texte);
    await page.locator(".mbe-sheet-size").tap();
    await bouton(page, "Importer des photos").waitFor();
    await page.locator(".mbe-sheet-size").tap();
    await surface(page, texte);
  } finally {
    await page.close();
  }
}

export default async function (browser, base) {
  await stabilite(browser, base, 1180, 820, true);
  await stabilite(browser, base, 1024, 768, false);
  await stabilite(browser, base, 1920, 1080, false);
  await paysage(browser, base, 568, 320);
  await paysage(browser, base, 844, 390);
}
