import assert from "node:assert/strict";
import { verifierContour } from "../contour-devis.mjs";
import { ouvrir, ouvrirPieces } from "./ouvrir.mjs";

async function verifierCadre(cadre, avant) {
  await verifierContour(cadre);
  assert.deepEqual(await cadre.boundingBox(), avant, "Le contour déplace ou redimensionne la fiche");
  assert.ok(await cadre.evaluate((el) => {
    const style = getComputedStyle(el);
    const rayon = style.getPropertyValue("--radius-card").trim();
    return ["TopLeft", "TopRight", "BottomLeft", "BottomRight"].every((coin) =>
      style[`border${coin}Radius`] === rayon);
  }), "Les quatre coins doivent garder le rayon des fiches");
}

export default async function glisser(browser, base) {
  const page = await ouvrir(browser, base, "/app/quotes/3", { width: 1440, height: 1200 });
  const groupes = page.locator(".quote-lot").first().locator(".alternative-group");
  const ordre = () => groupes.evaluateAll((blocs) =>
    blocs.map((bloc) => [...bloc.querySelectorAll(".drag-row")].map((ligne) => ligne.id)));
  const etat = async () => ({
    ordre: await ordre(),
    choix: await groupes.getByRole("radio", { checked: true }).evaluateAll((radios) =>
      radios.map((radio) => radio.closest(".drag-row").id)),
    total: await page.locator(".total-gross").innerText(),
  });

  async function deplacer(depart, rang, cible, annuler, sousTitre = false) {
    const avant = await etat();
    const ligne = depart.locator(".drag-row").nth(rang);
    // La première poignée déplace tout le groupe, les suivantes une variante chacune.
    const source = rang === 0 ? depart : ligne;
    await ligne.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
    // Au repos, le titre collant recouvre le haut de cette cible.
    if (sousTitre) await cible.evaluate((el) => {
      const pane = el.closest(".quote-pane");
      const scroller = pane && getComputedStyle(pane).overflowY === "auto" ? pane : window;
      const resume = document.querySelector(".devis-sommaire").getBoundingClientRect();
      const titre = el.closest(".quote-lot").querySelector(".room-heading").getBoundingClientRect();
      scroller.scrollBy({ top: el.getBoundingClientRect().top - resume.bottom - titre.height / 2, behavior: "instant" });
    });
    const poignee = ligne.locator(".drag-handle");
    await poignee.hover();
    const origine = await poignee.boundingBox();
    const position = await source.boundingBox();
    const destination = await cible.boundingBox();
    await page.mouse.down();
    await page.mouse.move(origine.x + origine.width * 2, origine.y + origine.height / 2, { steps: 4 });
    await verifierCadre(source, position);

    // Chromium émet dragenter puis dragover lors de deux mouvements distincts.
    const x = destination.x + destination.width / 4;
    const y = destination.y + destination.height / 2;
    await page.mouse.move(x, y, { steps: 8 });
    await page.mouse.move(x + 1, y);
    await verifierCadre(cible, destination);
    await verifierCadre(source, position);
    assert.deepEqual(await etat(), avant, "Le survol ne doit pas modifier le devis");

    if (annuler) {
      await page.keyboard.press("Escape");
      await page.mouse.up();
      await page.locator(".quote-lot .is-dragging, .quote-lot .drop-over").waitFor({ state: "detached" });
      assert.deepEqual(await etat(), avant, "Échap doit préserver les groupes, les choix et le total");
      return;
    }

    await Promise.all([
      page.waitForResponse((response) =>
        response.request().method() === "POST" && response.ok() &&
        new URLSearchParams(response.request().postData()).get("intent") === "save"),
      page.mouse.up(),
    ]);
    await page.getByText(/^Enregistré le/).first().waitFor();
    await page.reload({ waitUntil: "networkidle" });
    await ouvrirPieces(page);
  }

  try {
    await ouvrirPieces(page);
    const initial = await ordre();
    assert.deepEqual(initial.map((bloc) => bloc.length), [1, 1, 1]);
    const [[a], [b], [c]] = initial;
    const premier = groupes.nth(0), second = groupes.nth(1);
    await deplacer(second, 0, premier, true, true);
    await deplacer(second, 0, premier, false);
    assert.deepEqual(await ordre(), [[a, b], [c]]);
    assert.ok(await premier.getByRole("radio").first().isChecked());

    await deplacer(premier, 0, second, true);
    await deplacer(premier, 1, second, true);
    await deplacer(premier, 1, second, false);
    assert.deepEqual(await ordre(), [[a], [c, b]]);
    assert.ok(await second.getByRole("radio").first().isChecked());
  } finally { await page.close(); }
}
