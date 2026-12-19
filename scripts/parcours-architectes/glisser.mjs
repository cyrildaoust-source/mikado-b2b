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

// L'aperçu suit la souris. Ni sa source ni sa destination ne doivent servir de témoin.
async function positionApercu(page, source, cible) {
  const cadre = page.locator(".pro-app[data-espace-pro] .drag-preview");
  await cadre.waitFor();
  assert.equal(await page.locator(".drag-preview").count(), 1);
  const boite = await cadre.boundingBox();
  const { width, height } = page.viewportSize();
  assert.ok(boite.x >= 0 && boite.y >= 0 && boite.x + boite.width <= width && boite.y + boite.height <= height,
    "Le cadre flottant doit rester entièrement visible");
  for (const bloc of [source, cible]) {
    const fixe = await bloc.boundingBox();
    assert.notDeepEqual([boite.x, boite.y], [fixe.x, fixe.y], "L’aperçu se confond avec une fiche fixe");
  }
  return boite;
}

async function verifierFlottant(page, source, cible) {
  const cadre = page.locator(".pro-app[data-espace-pro] .drag-preview");
  const { width, height } = page.viewportSize();
  const x = Math.round(width / 3), y = Math.round(height / 3);
  const position = await source.boundingBox();
  await page.mouse.move(x, y, { steps: 4 });
  const a = await positionApercu(page, source, cible);
  const lignes = await source.locator(".drag-row").count();
  assert.deepEqual(await cadre.locator("b").allTextContents(),
    lignes > 1 ? [`+${lignes - 1}`] : [], "Le compteur suit les lignes réellement déplacées");
  assert.equal(await cadre.locator("button, input, textarea, [id]").count(), 0);
  const jetons = (el) => ["--mikado", "--radius-card"].map((nom) => getComputedStyle(el).getPropertyValue(nom).trim());
  assert.deepEqual(await cadre.evaluate(jetons), await source.evaluate(jetons));
  assert.equal(await cadre.evaluate((el) => getComputedStyle(el).pointerEvents), "none");
  assert.ok(a.x > x && a.y > y && a.x - x <= 32 && a.y - y <= 32,
    `L’aperçu (${a.x}, ${a.y}) doit rester près du pointeur (${x}, ${y})`);
  await verifierCadre(cadre, a);

  await page.mouse.move(x + 64, y + 36, { steps: 4 });
  const b = await positionApercu(page, source, cible);
  assert.deepEqual(b, { ...a, x: a.x + 64, y: a.y + 36 }, "L’aperçu doit suivre les deux axes de la souris");
  assert.deepEqual(await source.boundingBox(), position, "La source se déplace avec l’aperçu");

  // Au coin inférieur droit, la fiche doit pouvoir remonter sans se faire rogner.
  const droite = width - 28, bas = height - Math.floor(a.height * 3 / 4);
  await page.mouse.move(droite, bas, { steps: 4 });
  const bord = await positionApercu(page, source, cible);
  const limite = await page.locator(".pro-app[data-espace-pro]").evaluate((app) => app.getBoundingClientRect().right);
  assert.ok(bord.x + bord.width < limite, "Le bord droit doit rester dans la surface visible de l’application");
  assert.ok(bord.y + bord.height <= bas, "L’aperçu doit remonter au-dessus du pointeur");
  assert.ok(Math.abs(bord.x + bord.width - droite) <= 32, "L’aperçu doit rejoindre le bord droit");
  assert.deepEqual([bord.width, bord.height], [a.width, a.height]);
  await verifierCadre(cadre, bord);
}

async function verifierSurCible(page, source, cible, x, y) {
  const apercu = await positionApercu(page, source, cible);
  assert.ok(await cible.evaluate((el, point) => el.contains(document.elementFromPoint(point.x, point.y)), { x, y }),
    "Le pointeur doit atteindre la vraie cible de dépôt");
  assert.ok(apercu.x > x && apercu.y > y && apercu.x - x <= 32 && apercu.y - y <= 32,
    "L’aperçu doit revenir près du pointeur en quittant le bord");
  await verifierCadre(page.locator(".drag-preview"), apercu);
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
    // Réserver la largeur d’une barre de défilement classique, même sur macOS.
    const gouttiere = sousTitre ? await page.addStyleTag({ content: "html { width: calc(100% - 15px) }" }) : null;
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
    await verifierFlottant(page, source, cible);
    await verifierCadre(source, position);

    // Chromium émet dragenter puis dragover lors de deux mouvements distincts.
    // Garder l’aperçu entre le bord gauche et le milieu du cadre mesuré.
    const x = Math.round(destination.x + destination.width / 8);
    const y = Math.round(destination.y + destination.height / 2);
    await page.mouse.move(x, y, { steps: 8 });
    await page.mouse.move(x + 1, y);
    await verifierSurCible(page, source, cible, x + 1, y);
    await verifierCadre(cible, destination);
    await verifierCadre(source, position);
    assert.deepEqual(await etat(), avant, "Le survol ne doit pas modifier le devis");

    if (annuler) {
      await page.keyboard.press("Escape");
      await page.mouse.up();
      await page.locator(".drag-preview").waitFor({ state: "detached" });
      await page.locator(".quote-lot .is-dragging, .quote-lot .drop-over").waitFor({ state: "detached" });
      await gouttiere?.evaluate((el) => el.remove());
      assert.deepEqual(await etat(), avant, "Échap doit préserver les groupes, les choix et le total");
      return;
    }

    await Promise.all([
      page.waitForResponse((response) =>
        response.request().method() === "POST" && response.ok() &&
        new URLSearchParams(response.request().postData()).get("intent") === "save"),
      page.mouse.up(),
    ]);
    await page.locator(".drag-preview").waitFor({ state: "detached" });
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
