import assert from "node:assert/strict";
import { ajouterTexte, enregistrerTexte, lireTexte } from "./carnets.mjs";
import { ouvrir } from "./ouvrir.mjs";

async function verifierLigne(feuille, texte) {
  const mesures = await feuille.evaluate(async (zone) => {
    const champ = zone.querySelector("textarea");
    const style = getComputedStyle(champ);
    const ligne = parseFloat(style.lineHeight);
    const encre = document.createElement("canvas").getContext("2d");
    encre.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const largeur = encre.measureText(champ.value).width;
    const rect = champ.getBoundingClientRect();

    const visible = await new Promise((resolve) => {
      const observation = new IntersectionObserver(([entree]) => {
        observation.disconnect();
        resolve(entree.intersectionRect);
      });

      observation.observe(zone);
    });

    return {
      texte: champ.value,
      largeur: visible.width,
      hauteur: visible.height,
      taille: parseFloat(style.fontSize),
      entiere: champ.scrollTop === 0 && champ.clientWidth >= largeur && champ.clientHeight >= Math.floor(ligne)
        && [1, largeur / 2, largeur - 1].every((x) =>
          [1, ligne - 1].every((y) => document.elementFromPoint(rect.x + x, rect.y + y) === champ)),
    };
  });

  assert.equal(mesures.texte, texte);
  assert.ok(mesures.largeur >= 132 && mesures.hauteur >= 88, JSON.stringify(mesures));
  assert.ok(mesures.taille >= 12 && mesures.entiere, JSON.stringify(mesures));
}

async function saisir(browser, base, format, planche) {
  const chemin = planche ? "/app/quotes/3/moodboard" : "/app/carnets";
  const page = await ouvrir(browser, base, chemin, format);
  const activer = (cible, options) => format.mobile ? cible.tap(options) : cible.click(options);
  const bouton = (name) => page.getByRole("button", { name, exact: true });

  try {
    if (!planche) {
      await activer(bouton("Nouveau tableau blanc"));
      await ajouterTexte(page, format.mobile);
    } else {
      await activer(bouton("Texte"));
    }

    const feuille = page.locator(planche ? ".mbe-board" : ".cn-whiteboard");
    const texte = planche ? "Noyer 180" : "Baie 180";
    await feuille.locator("textarea:focus").waitFor();
    await page.keyboard.type(texte);
    await verifierLigne(feuille, texte);

    // L'agrandissement du champ ne doit ni modifier le cadre ni tronquer la note.
    const suite = String(format.width);
    await page.keyboard.press("Enter");
    await page.keyboard.type(suite);
    if (!planche) {
      const [note] = await enregistrerTexte(page);
      assert.equal(note.text, texte + "\n" + suite);
      assert.ok(note.width > 0 && note.height >= 2 * note.fontSize);
      await page.reload({ waitUntil: "networkidle" });
      await lireTexte(page, note.text);
      await page.keyboard.press("Escape");
      return;
    }
    await page.keyboard.press("Escape");
    await page.locator(".mbe-status.saved").waitFor();
    await page.reload({ waitUntil: "networkidle" });
    const bloc = feuille.locator(".mood-text").filter({ hasText: texte + "\n" + suite });
    assert.equal(await bloc.textContent(), texte + "\n" + suite);

    const proportions = await bloc.evaluate((el) => {
      const largeur = el.parentElement.getBoundingClientRect().width;

      return {
        cadre: el.getBoundingClientRect().width / largeur,
        police: parseFloat(getComputedStyle(el.firstElementChild ?? el).fontSize) / largeur,
      };
    });

    assert.ok(Math.abs(proportions.cadre - 0.3) < 0.001);
    assert.ok(Math.abs(proportions.police - 0.015) < 0.001);
  } finally {
    await page.close();
  }
}

export default async function (browser, base) {
  for (const [width, height] of [[320, 568], [568, 320], [1024, 768]]) {
    const format = { width, height, mobile: width < 600 };

    await saisir(browser, base, format, true);
    await saisir(browser, base, format, false);
  }
}
