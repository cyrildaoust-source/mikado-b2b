import assert from "node:assert/strict";
import { ouvrir } from "./ouvrir.mjs";

export default async function documents(browser, base) {
  for (const format of [{ width: 1440, height: 900 }, { width: 320, height: 568 }, { width: 300, height: 568 }]) {
    const page = await ouvrir(browser, base, "/app/quotes/2", format);
    const fenetre = page.getByRole("dialog").filter({ has: page.locator(".modal-scroll") });
    const projet = async (name) => {
      await page.getByRole("button", { name: "Projet", exact: true }).click();
      await page.getByRole("menuitem", { name, exact: true }).click();
      await fenetre.waitFor();
    };
    const position = () => fenetre.evaluate((el) => {
      const cadre = (e) => {
        const { x, y, width, height } = e.getBoundingClientRect();
        return [x, y, width, height];
      };
      return [cadre(el), ...[...el.querySelectorAll(".modal-actions > *")].map(cadre)];
    });
    try {
      const actions = page.locator(".quote-header .header-actions").getByRole("button");
      assert.deepEqual(await actions.allTextContents(), ["Partager", "Options PDF", "Projet"]);
      assert.deepEqual(await actions.evaluateAll((buttons) => buttons.map((b) => b.dataset.variant)),
        ["default", "secondary", "ghost"]);
      const cadres = await actions.evaluateAll((buttons) => buttons.map((b) => b.getBoundingClientRect().toJSON()));
      assert.ok(cadres.every((b) => b.y === cadres[0].y && b.x >= 0 && b.right <= format.width
        && (format.width > 700 || b.height >= 44)),
        "Les actions du devis tiennent sur une ligne");
      const envois = [];
      page.on("request", (req) => {
        const intent = new URLSearchParams(req.postData()).get("intent");
        if (intent) envois.push(intent);
      });
      await projet("Aperçu client");
      await fenetre.getByText("Cet aperçu n’envoie rien au client.").waitFor();
      const apercu = fenetre.getByRole("region", { name: "Aperçu client" });
      const contenu = await apercu.innerText();
      await page.keyboard.press("Escape");
      await fenetre.waitFor({ state: "hidden" });
      await page.getByRole("button", { name: "Partager", exact: true }).click();
      await fenetre.getByRole("heading", { name: "Préparer le partage" }).waitFor();
      await fenetre.getByRole("button", { name: "Figer la R1" }).waitFor();
      assert.equal(await apercu.innerText(), contenu);
      await page.keyboard.press("Escape");
      await fenetre.waitFor({ state: "hidden" });
      assert.deepEqual(envois, [], "Relire et ouvrir le partage ne figent ni n’envoient le devis");
      const pdf = page.getByRole("button", { name: "Options PDF", exact: true });
      await pdf.click();
      await fenetre.waitFor();
      await fenetre.getByText("Réglages · Devis commercial", { exact: true }).waitFor();
      const prix = fenetre.getByRole("radiogroup", { name: "Prix affichés" });
      await prix.getByText("TVAC", { exact: true }).click();
      await fenetre.getByText("Présentation inspiration", { exact: true }).click();
      assert.equal(await prix.locator('[aria-checked="true"]').getAttribute("value"), "tvac");
      await fenetre.getByText("Sans prix", { exact: true }).click();
      assert.equal(await prix.count(), 0);
      await fenetre.getByRole("button", { name: "Réglages d’origine" }).click();
      await page.keyboard.press("Escape");
      await fenetre.waitFor({ state: "hidden" });
      await pdf.click();
      await fenetre.waitFor();
      const initiale = await position();
      const modeles = fenetre.locator(".presentation-model");
      for (const i of [0, 2, 1]) {
        await modeles.nth(i).click();
        await modeles.nth(i).locator('[role=radio][aria-checked=true]').waitFor({ state: "attached" });
        assert.deepEqual(await position(), initiale, "Le modèle déplace les actions du document");
        assert.equal(await fenetre.locator("a[download]").count(), i === 1 ? 0 : 1);
      }
      await page.keyboard.press("Escape");
      await fenetre.waitFor({ state: "hidden" });

      await page.route("**/app/quotes/2/verification", (r) =>
        r.fulfill({ status: 503, json: { error: "Catalogue indisponible" } }), { times: 1 });
      await projet("Vérifier le devis");
      await fenetre.getByRole("alert").waitFor();
      const erreur = await position();
      await fenetre.getByRole("button", { name: "Relire le catalogue" }).click();
      await fenetre.locator(".quote-check-tiles").waitFor();
      await fenetre.locator(".modal-actions").evaluate((el) =>
        Promise.allSettled(el.getAnimations({ subtree: true }).map((a) => a.finished)));
      assert.deepEqual(await position(), erreur, "La relecture déplace la fenêtre de vérification");
    } finally { await page.close(); }
  }
  const page = await ouvrir(browser, base, "/app/quotes/2");
  try {
    const bouton = (name) => page.getByRole("button", { name, exact: true });
    const prix = page.getByRole("radiogroup", { name: "Prix affichés" });
    const choix = () => prix.locator('[aria-checked="true"]').getAttribute("value");
    await bouton("Options PDF").click();
    assert.equal(await choix(), "tvac", "Une société reçoit aussi la proposition TVAC");
    await prix.getByText("HTVA", { exact: true }).click();
    assert.equal(await choix(), "htva");
    await prix.getByText("TVAC", { exact: true }).click();
    await bouton("Figer la version").click();
    await bouton("Figer la R1").waitFor();
    assert.equal(await choix(), "tvac");
    await bouton("Figer la R1").click();
    await page.getByText("Réglages · Devis commercial", { exact: true }).waitFor({ timeout: 30000 });
    assert.equal(await choix(), "tvac", "La fenêtre reprend le choix de la version figée");
    await page.getByRole("link", { name: "Télécharger", exact: true }).waitFor();
    await page.keyboard.press("Escape");
    await bouton("Partager").click();
    const partage = page.getByRole("dialog", { name: "Partager la R1" });
    await partage.getByRole("radio", { name: "PDF remis à la main" }).click();
    const telecharger = bouton("Télécharger le PDF");
    assert.equal(await telecharger.getAttribute("data-variant"), "default");
    assert.equal(await bouton("Marquer comme envoyé").getAttribute("data-variant"), "secondary");
    const [pdf] = await Promise.all([page.waitForEvent("download"), telecharger.click()]);
    assert.match(pdf.suggestedFilename(), /-R1\.pdf$/);
    await page.reload({ waitUntil: "networkidle" });
    await bouton("Partager").click();
    await partage.getByRole("radio", { name: "PDF remis à la main" }).click();
    await bouton("Marquer comme envoyé").waitFor();
  } finally { await page.close(); }
}
