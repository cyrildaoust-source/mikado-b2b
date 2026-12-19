import assert from "node:assert/strict";
import sharp from "sharp";

// Un séparateur ou une image peut masquer le contour sans changer son épaisseur CSS.
export async function verifierContour(cadre) {
  const couleur = await cadre.evaluate((el) => getComputedStyle(el).getPropertyValue("--mikado").trim());
  const bleu = Buffer.from(couleur.slice(1), "hex");
  const options = { scale: "css", animations: "disabled" };
  const fixe = await cadre.evaluate((el) => getComputedStyle(el).position === "fixed");
  const boite = await cadre.boundingBox();
  // Mesurer le calque dans la fenêtre telle quelle. Une capture de l’élément
  // peut faire défiler la page avant de prendre l’image du geste.
  const capture = fixe
    ? sharp(await cadre.page().screenshot(options)).extract({
      left: Math.floor(boite.x), top: Math.floor(boite.y),
      width: Math.ceil(boite.x + boite.width) - Math.floor(boite.x),
      height: Math.ceil(boite.y + boite.height) - Math.floor(boite.y),
    })
    : sharp(await cadre.screenshot(options));
  const { data, info: { width, height, channels } } = await capture.raw().toBuffer({ resolveWithObject: true });
  const estBleu = (x, y) => {
    const p = (y * width + x) * channels;
    return data.subarray(p, p + 3).equals(bleu);
  };
  const epaisseur = (x, y, dx, dy) =>
    [0, 1, 2, 3].filter((i) => estBleu(x + i * dx, y + i * dy)).length;
  const milieu = Math.floor(width / 2), centre = Math.floor(height / 2);
  assert.deepEqual([
    epaisseur(milieu, 0, 0, 1), epaisseur(milieu, height - 1, 0, -1),
    epaisseur(0, centre, 1, 0), epaisseur(width - 1, centre, -1, 0),
  ], [2, 2, 2, 2], `Contour en haut, en bas, à gauche et à droite de ${cadre} en (${boite.x}, ${boite.y}), ${width} × ${height}`);
  for (const x of [1, width - 2]) {
    for (const y of [1, height - 2]) {
      assert.ok(!estBleu(x, y), `Coin rectangulaire à ${x}, ${y} sur ${cadre}`);
    }
  }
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
