import assert from "node:assert/strict";
import { ouvrir } from "./ouvrir.mjs";

export default async function (browser, base) {
  const page = await ouvrir(browser, base, "/app/quotes/3");
  const titre = page.getByRole("textbox", { name: "Nom du projet" });
  const liste = page.getByRole("link", { name: "Projets et devis", exact: true });
  const enregistre = () => page.getByText(/^Enregistré le /).first().waitFor();
  const recharger = () => page.goto(base + "/app/quotes/3", { waitUntil: "networkidle", timeout: 20000 });
  const retour = async () => {
    await page.waitForURL(base + "/app/devis");
    await titre.waitFor({ state: "detached" });
    await recharger();
  };
  try {
    await titre.fill("Atelier du parc");
    await liste.click();
    await retour();
    assert.equal(await titre.inputValue(), "Atelier du parc");

    // Corriger et demander à quitter pendant le premier enregistrement.
    // La navigation doit attendre aussi la confirmation de la correction.
    const url = base + "/app/quotes/3.data*";
    let reprendre;
    const attente = new Promise((resolve) => { reprendre = resolve; });
    await page.route(url, async (route) => {
      const reponse = await route.fetch();
      await attente;
      await route.fulfill({ response: reponse });
    }, { times: 1 });
    const parti = page.waitForRequest((r) => r.method() === "POST" && r.url().startsWith(base + "/app/quotes/3.data"));
    await titre.fill("Atelier provisoire");
    await parti;
    await titre.fill("Atelier corrigé");
    await liste.click();
    await page.getByRole("dialog", { name: "Enregistrement…" }).waitFor();
    reprendre();
    await retour();
    assert.equal(await titre.inputValue(), "Atelier corrigé");

    // Le serveur a enregistré le titre, mais la réponse n'arrive jamais.
    let couper = true;
    await page.route(url, async (route) => {
      const form = new URLSearchParams(route.request().postData() ?? "");
      if (!couper || form.get("intent") !== "save") return route.continue();
      couper = false;
      const reponse = await route.fetch();
      assert.match(await reponse.text(), /Devis enregistré/);
      await route.abort("connectionclosed");
    });
    await titre.fill("Atelier du parc nord");
    await page.getByText(/La connexion a été interrompue/).waitFor();
    await titre.fill("Atelier du parc sud");
    await enregistre();
    await recharger();
    assert.equal(await titre.inputValue(), "Atelier du parc sud");

    // Une saisie incomplète doit rester récupérable depuis cet appareil.
    await titre.fill("");
    await liste.click();
    await page.getByRole("button", { name: "Garder une copie et quitter" }).click();
    await retour();
    await page.getByRole("button", { name: "Restaurer la saisie" }).click();
    assert.equal(await titre.inputValue(), "");
    await titre.fill("Atelier du parc restauré");
    await enregistre();
    await recharger();
    assert.equal(await titre.inputValue(), "Atelier du parc restauré");
  } finally {
    await page.close();
  }
}
