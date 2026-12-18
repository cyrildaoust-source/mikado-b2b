import assert from "node:assert/strict";
import sharp from "sharp";

// Un séparateur ou une image peut masquer le contour sans changer son épaisseur CSS.
export async function verifierContour(cadre) {
  const couleur = await cadre.evaluate((el) => getComputedStyle(el).getPropertyValue("--mikado").trim());
  const bleu = Buffer.from(couleur.slice(1), "hex");
  const capture = await cadre.screenshot({ scale: "css", animations: "disabled" });
  const { data, info: { width, height, channels } } = await sharp(capture).raw().toBuffer({ resolveWithObject: true });
  const epaisseur = (x, y, dx, dy) => [0, 1, 2, 3].filter((i) => {
    const p = ((y + i * dy) * width + x + i * dx) * channels;
    return data.subarray(p, p + 3).equals(bleu);
  }).length;
  const milieu = Math.floor(width / 2), centre = Math.floor(height / 2);
  assert.deepEqual([
    epaisseur(milieu, 0, 0, 1), epaisseur(milieu, height - 1, 0, -1),
    epaisseur(0, centre, 1, 0), epaisseur(width - 1, centre, -1, 0),
  ], [2, 2, 2, 2], `Contour en haut, en bas, à gauche et à droite de ${cadre}`);
}

export async function verifierClic(ligne, cadre = ligne) {
  const position = { x: 60, y: 6 };
  await ligne.click({ position, trial: true });
  await ligne.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
  const avant = await cadre.boundingBox();
  await ligne.click({ position });
  assert.ok(await ligne.evaluate((el) => el.matches(":focus")));
  assert.deepEqual(await cadre.boundingBox(), avant, "La fiche se déplace au clic");
  await verifierContour(cadre);
}
