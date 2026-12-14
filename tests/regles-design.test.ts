import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  BOUTONS,
  ETATS,
  JETONS,
  PROPRIETES,
  TRANSPARENT,
  cleBouton,
  cleJeton,
  constats,
  cssSurcharges,
  exporter,
  feuilleRegles,
  nettoyer,
  varBouton,
} from "../app/domain/regles";

// Règles du design (/mark, Cyril, 14/12/2026) : une seule source, des règles
// qui s'appliquent, rien de libre.
const lire = (f: string) =>
  readFileSync(new URL(`../app/styles/${f}`, import.meta.url), "utf8").replace(
    /\/\*[\s\S]*?\*\//g,
    "",
  );

test("regles.css est à jour avec composants.json (npm run regles:css)", () => {
  assert.equal(
    readFileSync(new URL("../app/styles/regles.css", import.meta.url), "utf8"),
    feuilleRegles(),
  );
});

test("regles.css est chargé par l'outil pro", () => {
  assert.match(
    readFileSync(
      new URL("../app/styles/ensemble.css", import.meta.url),
      "utf8",
    ),
    /@import "\.\/regles\.css";/,
  );
});

test("chaque bouton a une valeur par état et par propriété, toujours un jeton", () => {
  const cles = new Set(JETONS.map((j) => j.cle));
  for (const b of BOUTONS)
    for (const e of ETATS)
      for (const p of PROPRIETES) {
        const v = b.etats[e.cle]?.[p.cle];
        assert.ok(v, `${b.cle}.${e.cle}.${p.cle} manque`);
        assert.ok(
          v === TRANSPARENT || cles.has(v),
          `${b.cle}.${e.cle}.${p.cle} : « ${v} » n'est pas un jeton`,
        );
      }
});

test("les valeurs du code passent les contrôles (contraste compris)", () => {
  assert.deepEqual(constats({}), []);
});

test("la charte lit chaque variable de bouton, aucune couleur recopiée", () => {
  const charte = lire("charte.css");
  for (const b of BOUTONS)
    for (const e of ETATS)
      for (const p of PROPRIETES)
        assert.ok(
          charte.includes(`var(${varBouton(b.cle, e.cle, p.cle)})`),
          `${varBouton(b.cle, e.cle, p.cle)} n'est lu nulle part`,
        );
  // Bloc des boutons de la charte : plus de #fff en dur.
  const boutons = charte.slice(
    charte.indexOf("button,\n.button {"),
    charte.indexOf(":where(button, a, summary"),
  );
  assert.doesNotMatch(boutons, /#fff\b|#ffffff\b/i);
});

test("un texte illisible sur son fond est refusé", () => {
  const refus = constats({
    [cleBouton("principal", "repos", "fond")]: "surface",
  });
  assert.equal(refus.length, 1);
  assert.match(refus[0].message, /principal \(au repos\) : contraste/);
});

test("une valeur libre ou une clé inconnue est refusée", () => {
  assert.equal(constats({ [cleJeton("mikado")]: "bleu" }).length, 1);
  assert.equal(constats({ [cleJeton("inconnu")]: "#000000" }).length, 1);
  assert.equal(
    constats({ [cleBouton("principal", "repos", "fond")]: "#123456" }).length,
    1,
  );
  assert.equal(constats({ "bouton:fantome.repos.fond": "ink" }).length, 1);
});

test("les surcharges se posent en :root, une valeur égale au code s'efface", () => {
  const mikado = JETONS.find((j) => j.cle === "mikado")!;
  assert.deepEqual(
    nettoyer({ [cleJeton("mikado")]: mikado.valeur.toUpperCase() }),
    {},
  );
  const css = cssSurcharges({
    [cleJeton("mikado")]: "#7a1f5c",
    [cleBouton("tertiaire", "survol", "fond")]: "mikado-soft",
  });
  assert.match(css, /^:root\{/);
  assert.match(css, /--mikado:#7a1f5c/);
  assert.match(css, /--primary:var\(--mikado\)/);
  assert.match(css, /--bouton-tertiaire-survol-fond:var\(--mikado-soft\)/);
  assert.equal(cssSurcharges({}), "");
  // Rien d'invalide ne passe dans la page.
  assert.equal(
    cssSurcharges({ [cleJeton("mikado")]: "red;}body{display:none" }),
    "",
  );
});

test("l'export reporte les surcharges dans les deux fichiers", () => {
  const { jetons, composants } = exporter({
    [cleJeton("mikado")]: "#7a1f5c",
    [cleBouton("danger", "survol", "fond")]: "warn-bg",
  });
  assert.equal(jetons.couleurs.mikado.valeur, "#7a1f5c");
  assert.equal(
    composants.boutons.find((b) => b.cle === "danger")!.etats.survol.fond,
    "warn-bg",
  );
});

test("/mark est réservé au compte Mikado Deco", () => {
  const src = readFileSync(
    new URL("../app/routes/mark.tsx", import.meta.url),
    "utf8",
  );
  assert.equal(src.match(/requireAdmin\(c\)/g)?.length, 2, "loader et action");
});
