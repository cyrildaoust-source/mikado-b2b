import assert from "node:assert/strict";
import { setTimeout as pause } from "node:timers/promises";
import { verifierClic } from "../contour-devis.mjs";
import { ouvrir, ouvrirPieces } from "./ouvrir.mjs";

async function verifierVariantes(groupe) {
  const ligne = groupe.locator(".drag-row").nth(1);
  const separateur = () => ligne.evaluate((el) => getComputedStyle(el, "::before").borderTopWidth);
  const repos = await separateur();
  assert.equal(repos, "1px");
  await verifierClic(groupe.locator(".drag-row").first());
  await verifierClic(ligne);
  await ligne.locator("input[type=number]").first().focus();
  assert.equal(await separateur(), repos, "Le séparateur revient dès que le focus passe au champ");
}

async function rechargerVariantes(page) {
  const groupe = page.getByRole("radiogroup", { name: /Variante de/ });
  const choix = groupe.getByRole("radio", { checked: true });
  const valeur = await choix.getAttribute("value");
  const erreurs = [];
  page.on("pageerror", (e) => erreurs.push(e.message));
  page.on("console", (message) => {
    if (message.type() === "error" && /#421|hydrati/i.test(message.text())) erreurs.push(message.text());
  });
  // Retarder les scripts jusqu'à la lecture du HTML, puis les éventuels
  // contrôles chargés à la demande pendant l’hydratation (React 421).
  let charger;
  const pret = new Promise((ok) => { charger = ok; });
  await page.route("**/*.js", async (route) => {
    await pret;

    if (route.request().url().includes("/radio-group-")) await pause(400);
    await route.fallback();
  });

  let initial;
  try {
    await page.reload({ waitUntil: "commit" });
    // Les pièces sont repliées à l’ouverture. Vérifier le choix du HTML
    // avant tout script, puis l’identité du même élément après hydratation.
    initial = await page.locator('.product-heading input[type="radio"]:checked').elementHandle({ timeout: 5000 });
    assert.equal(await initial.getAttribute("value"), valeur);
  } finally { charger(); }

  await page.waitForLoadState("networkidle");
  assert.deepEqual(erreurs, []);
  assert.ok(await initial.evaluate((el) => el.isConnected && el.checked), "Le chargement a remplacé le choix actif");
  await ouvrirPieces(page);
  assert.equal(await choix.getAttribute("value"), valeur);
  await choix.focus();
  assert.ok(await choix.evaluate((el) => el === document.activeElement));
  await page.keyboard.press("ArrowDown");
  assert.notEqual(await choix.getAttribute("value"), valeur);
  assert.equal(await choix.count(), 1);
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
      await ouvrirPieces(page);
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
        await verifierVariantes(group);
      }
      await panel.locator(".pair-banner").waitFor({ state: "hidden" });
      await page.getByRole("button", { name: /^Autres actions pour Table/ }).first().click();
      await page.getByRole("menuitem", { name: "Ajouter une option" }).click();
      await panel.getByText("Le client peut ajouter cette option ou la laisser de côté.").waitFor();
      await page.waitForLoadState("networkidle");
      assert.equal(await finish.count(), 0, "Autre finition ne doit pas créer un supplément");
      await alignement(panel);

      if (width <= 1000) {
        await panel.locator(".pane-close").click();
        await panel.waitFor({ state: "hidden" });
        await page.getByText(/^Enregistré le/).first().waitFor();
        await rechargerVariantes(page);
      }
    } finally { await page.close(); }
  }
}
