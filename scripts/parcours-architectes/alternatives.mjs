import assert from "node:assert/strict";
import sharp from "sharp";
import { ouvrir } from "./ouvrir.mjs";

// Le séparateur peut recouvrir un pixel du focus sans changer son épaisseur CSS.
async function verifierContour(groupe) {
  const ligne = groupe.locator(".drag-row").nth(1);
  const separateur = () => ligne.evaluate((el) => getComputedStyle(el, "::before").borderTopWidth);
  const repos = await separateur();
  assert.equal(repos, "1px");
  await ligne.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
  await ligne.click({ position: { x: 60, y: 6 } });
  const couleur = await ligne.evaluate((el) => getComputedStyle(el).outlineColor);
  const bleu = Buffer.from(couleur.match(/\d+/g).map(Number));
  const capture = await ligne.screenshot({ scale: "css", animations: "disabled" });
  const { data, info: { width, height, channels } } = await sharp(capture).raw().toBuffer({ resolveWithObject: true });
  const epaisseur = (x, y, dx, dy) => [0, 1, 2, 3].filter((i) => {
    const p = ((y + i * dy) * width + x + i * dx) * channels;
    return data.subarray(p, p + 3).equals(bleu);
  }).length;
  const milieu = Math.floor(width / 2), centre = Math.floor(height / 2);
  assert.deepEqual([
    epaisseur(milieu, 0, 0, 1), epaisseur(milieu, height - 1, 0, -1),
    epaisseur(0, centre, 1, 0), epaisseur(width - 1, centre, -1, 0),
  ], [2, 2, 2, 2], "Contour de la variante en haut, en bas, à gauche et à droite");
  await ligne.locator("input[type=number]").first().focus();
  assert.equal(await separateur(), repos, "Le séparateur revient dès que le focus passe au champ");
}

async function alignement(panel) {
  const centre = async (selector) => {
    const rect = await panel.locator(selector).boundingBox();

    return rect.y + rect.height / 2;
  };
  const title = await centre(".pane-heading h2");
  assert.ok(Math.abs(title - await centre(".price-view-menu button")) < 2, "Menu des prix décalé");
  assert.ok(Math.abs(title - await centre(".pane-close")) < 2, "Fermeture décalée");
  const clear = await panel.locator(".pane-reset").boundingBox();
  const search = await panel.getByRole("searchbox", { name: "Rechercher un produit" }).boundingBox();
  const cancel = await panel.locator(".pair-head button").boundingBox();
  const product = await panel.locator(".pair-target").boundingBox();
  assert.ok(clear.y + clear.height <= search.y, "Tout effacer chevauche la recherche");
  assert.ok(cancel.y + cancel.height < product.y, "Annuler touche le produit");
  assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
}

export default async function alternatives(browser, base) {
  for (const width of [1440, 390]) {
    const page = await ouvrir(browser, base, "/app/quotes/2", { width, height: 900 });

    try {
      const searches = [];
      page.on("request", (request) => {
        const url = new URL(request.url());
        if (url.pathname === "/app/catalogue.data" && url.searchParams.has("panneau"))
          searches.push(url.searchParams.get("famille"));
      });
      // Le volet doit pouvoir s'ouvrir avant que la catégorie ne soit connue.
      let resolve;
      const pending = new Promise((ok) => { resolve = ok; });
      if (width > 1000) {
        await page.route("**/app/catalog?kind=family&*", async (route) => {
          await pending;
          await route.continue();
        });
      }
      await page.getByRole("button", { name: /^Autres actions pour Table/ }).first().click();
      await page.getByRole("menuitem", { name: "Proposer une variante" }).click();
      const panel = page.locator(".catalogue-pane.open");
      await panel.waitFor();
      resolve();
      const finish = panel.getByRole("button", { name: "Autre finition" });
      await finish.waitFor();
      await panel.getByText("Le client choisit une seule variante.").waitFor();
      await panel.locator(".pane-reset:enabled").waitFor();
      await panel.locator(".catalogue-item").first().waitFor();
      assert.ok(searches.length && searches.every((name) => name?.includes("Tables")), "Requête sans catégorie");
      assert.match(await panel.locator(".catalogue-item").first().innerText(), /Pawn/);
      await alignement(panel);
      if (width > 1000) {
        const separator = page.locator(".quote-workspace [data-separator]");
        const grip = await separator.boundingBox();
        await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
        await page.mouse.down();
        for (const x of [320, 680, 420]) {
          await page.mouse.move(x, grip.y + grip.height / 2, { steps: 4 });
          await alignement(panel);
        }
        await page.mouse.up();
      }
      await finish.click();
      await page.getByRole("dialog").getByRole("button", { name: "Proposer en variante" }).waitFor();
      await page.keyboard.press("Escape");
      await page.getByRole("dialog").waitFor({ state: "hidden" });
      await finish.waitFor();
      await panel.locator(".pane-reset").click();
      await panel.getByRole("searchbox", { name: "Rechercher un produit" }).fill("introuvablexyz");
      await panel.getByText("Aucun produit trouvé", { exact: true }).waitFor();
      await panel.locator(".pane-reset").click();
      await panel.locator(".catalogue-item").first().waitFor();
      if (width > 1000) {
        await panel.locator(".pair-head button").click();
      } else {
        await finish.click();
        await page.getByRole("dialog").getByRole("button", { name: "Proposer en variante" }).click();
        await panel.waitFor({ state: "hidden" });
        const group = page.getByRole("radiogroup", { name: /Variante de/ });
        await group.waitFor();
        assert.equal(await group.getByRole("radio").count(), 2);
        assert.equal(await group.getByRole("radio", { checked: true }).count(), 1);
        await verifierContour(group);
      }
      await panel.locator(".pair-banner").waitFor({ state: "hidden" });
      await page.getByRole("button", { name: /^Autres actions pour Table/ }).first().click();
      await page.getByRole("menuitem", { name: "Ajouter une option" }).click();
      await panel.getByText("Le client peut ajouter cette option ou la laisser de côté.").waitFor();
      await page.waitForLoadState("networkidle");
      assert.equal(await finish.count(), 0, "Autre finition ne doit pas créer un supplément");
      await alignement(panel);
    } finally { await page.close(); }
  }
}
