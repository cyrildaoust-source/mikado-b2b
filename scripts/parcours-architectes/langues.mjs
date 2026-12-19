import assert from "node:assert/strict";
import { ouvrir, ouvrirPieces } from "./ouvrir.mjs";

export default async function langues(browser, base) {
  const page = await ouvrir(browser, base, "/app/compte");

  const afficherLangue = async (onglet) => {
    const bouton = onglet.locator("#account-language > [data-slot=collapsible-trigger]");
    if (await bouton.getAttribute("aria-expanded") === "false") await bouton.click();
  };
  const choisir = async (onglet, langue) => {
    await afficherLangue(onglet);
    await Promise.all([
      onglet.waitForNavigation({ waitUntil: "networkidle" }),
      onglet.getByRole("combobox").selectOption(langue),
    ]);
    assert.equal(await onglet.locator("html").getAttribute("lang"), langue);
  };

  const texte = async () => (await page.getByRole("main").innerText()).replace(/[\u00a0\u202f]/g, " ");

  try {
    await choisir(page, "nl");
    assert.equal(await page.locator(".architect-nav").count(), 0);
    await page.locator(".account-return a").click();
    await page.getByRole("link", { name: "Projecten en offertes" }).click();
    await page.getByRole("heading", { name: "Mijn offertes" }).waitFor();
    assert.match(await texte(), /€ 2\.572,50/);

    // Le libellé de sauvegarde néerlandais doit laisser le titre lisible.
    const planches = await page.context().newPage();
    try {
      await planches.goto(base + "/app/quotes/3/moodboard", { waitUntil: "networkidle" });
      await planches.locator(".mbe-status.saved").waitFor();
      for (const width of [300, 320, 360, 390, 421, 480, 481]) {
        await planches.setViewportSize({ width, height: 800 });
        const titre = await planches.locator(".mbe-title h1").boundingBox();
        const statut = await planches.locator(".mbe-status").boundingBox();
        assert.ok(titre && statut && (titre.x + titre.width <= statut.x ||
          titre.y + titre.height <= statut.y), `Titre et sauvegarde superposés à ${width} px`);
      }
    } finally {
      await planches.close();
    }

    // Cet onglet n'a jamais chargé le dictionnaire anglais.
    const autre = await page.context().newPage();

    try {
      await autre.goto(base + "/app/compte", { waitUntil: "networkidle" });
      await afficherLangue(autre);
      assert.equal(await autre.getByRole("combobox").inputValue(), "nl");
      await choisir(autre, "en");
    } finally {
      await autre.close();
    }

    await page.locator(".architect-nav .account-link").click();
    await page.getByRole("menuitem", { name: "Mijn account" }).click();
    await page.getByRole("heading", { name: "My account" }).waitFor();
    assert.match(await page.title(), /^My account/);
    await afficherLangue(page);
    assert.equal(await page.getByRole("combobox").inputValue(), "en");
    await page.getByRole("button", { name: /Your tier/ }).click();
    assert.match(await texte(), /€20,000\.00/);

    await page.locator(".account-return a").click();
    await page.getByRole("heading", { name: "My quotes" }).waitFor();
    assert.match(await texte(), /€2,572\.50/);

    // Sur téléphone, le total traduit et les flèches laissent sa ligne au nom.
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto(base + "/app/quotes/1", { waitUntil: "networkidle" });
    await ouvrirPieces(page);
    assert.match(await texte(), /€2,572\.50/);
    const titre = await page.getByRole("textbox", { name: /^Room name / }).first().boundingBox();
    const monter = await page.getByRole("button", { name: /^Move room .* up$/ }).first().boundingBox();
    assert.ok(titre.width >= 200, `Nom de pièce réduit à ${titre.width} px`);
    assert.ok(monter.y >= titre.y + titre.height, "La flèche comprime le nom de pièce");

    await page.goto(base + "/app/compte", { waitUntil: "networkidle" });
    await choisir(page, "nl");
    await page.goto(base + "/app/quotes/1", { waitUntil: "networkidle" });
    await ouvrirPieces(page);
    const prix = page.getByText("€ 1.065,00", { exact: true }).filter({ visible: true }).first();

    const lignes = await prix.evaluate((champ) => {
      const texte = document.createRange();
      texte.selectNodeContents(champ);

      return texte.getClientRects().length;
    });

    assert.equal(lignes, 1, "Le dernier chiffre du prix néerlandais passe à la ligne");
  } finally {
    await page.close();
  }
}
