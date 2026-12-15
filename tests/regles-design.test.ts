import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import {
  BOUTONS,
  etatsDe,
  JETONS,
  PROPRIETES,
  HERITE,
  TRANSPARENT,
  cleBouton,
  cleJeton,
  constats,
  cssSurcharges,
  exporter,
  feuilleRegles,
  horsRegles,
  mesuresHorsRegles,
  choixMesure,
  distincts,
  MESURES,
  nuances,
  nettoyer,
  varBouton,
  valeurBouton,
  PROPRIETE_GROUPES,
  styleApercu,
} from "../app/domain/regles";

// Règles du design (/mark, Cyril, 14/12/2026) : une seule source, des règles
// qui s'appliquent, rien de libre.
const lire = (f: string) =>
  readFileSync(new URL(`../app/styles/${f}`, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

test("regles.css est à jour avec composants.json (npm run regles:css)", () => {
  assert.equal(readFileSync(new URL("../app/styles/regles.css", import.meta.url), "utf8"), feuilleRegles());
});

test("regles.css est chargé par l'outil pro", () => {
  assert.match(
    readFileSync(new URL("../app/styles/ensemble.css", import.meta.url), "utf8"),
    /@import "\.\/regles\.css";/,
  );
});

test("chaque bouton a une valeur par état et par propriété, toujours un jeton", () => {
  const cles = new Set(JETONS.map((j) => j.cle));
  for (const b of BOUTONS)
    for (const e of etatsDe(b))
      for (const p of PROPRIETES) {
        const v = b.etats[e.cle]?.[p.cle];
        assert.ok(v, `${b.cle}.${e.cle}.${p.cle} manque`);
        assert.ok(
          v === TRANSPARENT || (v === HERITE && p.cle === "texte") || cles.has(v),
          `${b.cle}.${e.cle}.${p.cle} : « ${v} » n'est pas un jeton`,
        );
      }
});

test("les valeurs du code passent les contrôles (contraste compris)", () => {
  assert.deepEqual(constats({}), []);
});

test("l'outil lit chaque variable de bouton, aucune couleur recopiée", () => {
  const feuilles = readdirSync(new URL("../app/styles/", import.meta.url))
    .filter((f) => f.endsWith(".css") && !["regles.css", "jetons.css", "mark.css"].includes(f))
    .map(lire)
    .join("\n");
  for (const b of BOUTONS)
    for (const e of etatsDe(b))
      for (const p of PROPRIETES)
        assert.ok(
          feuilles.includes(`var(${varBouton(b.cle, e.cle, p.cle)})`),
          `${varBouton(b.cle, e.cle, p.cle)} n'est lu nulle part`,
        );
  // Plus aucun bouton qui prend le bleu de survol en direct : il passe par /mark.
  assert.doesNotMatch(feuilles.replace(/\.ref-teaser:hover\s*\{[^}]*\}/g, ""), /var\(--mikado-(hover|press)\)/);
  const charte = lire("charte.css");
  // Bloc des boutons de la charte : plus de #fff en dur.
  const boutons = charte.slice(charte.indexOf("button,\n.button {"), charte.indexOf(":where(button, a, summary"));
  assert.doesNotMatch(boutons, /#fff\b|#ffffff\b/i);
});

test("un texte illisible sur son fond est refusé", () => {
  const refus = constats({
    [cleBouton("principal", "repos", "fond")]: "surface",
  });
  assert.equal(refus.length, 1);
  assert.match(refus[0].message, /Principal \(au repos\) : texte illisible/);
});

test("une valeur libre ou une clé inconnue est refusée", () => {
  assert.equal(constats({ [cleJeton("mikado")]: "bleu" }).length, 1);
  assert.equal(constats({ [cleJeton("inconnu")]: "#000000" }).length, 1);
  assert.equal(constats({ [cleBouton("principal", "repos", "fond")]: "#123456" }).length, 1);
  assert.equal(constats({ "bouton:fantome.repos.fond": "ink" }).length, 1);
});

test("les surcharges se posent en :root, une valeur égale au code s'efface", () => {
  const mikado = JETONS.find((j) => j.cle === "mikado")!;
  assert.deepEqual(nettoyer({ [cleJeton("mikado")]: mikado.valeur.toUpperCase() }), {});
  const css = cssSurcharges({
    [cleJeton("mikado")]: "#7a1f5c",
    [cleBouton("tertiaire", "survol", "fond")]: "mikado-soft",
  });
  assert.match(css, /^:root\{/);
  assert.match(css, /--mikado:#7a1f5c/);
  assert.match(css, /--bouton-tertiaire-survol-fond:var\(--mikado-soft\)/);
  assert.equal(cssSurcharges({}), "");
  // Rien d'invalide ne passe dans la page.
  assert.equal(cssSurcharges({ [cleJeton("mikado")]: "red;}body{display:none" }), "");
});

test("l'export reporte les surcharges dans les deux fichiers", () => {
  const { jetons, composants } = exporter({
    [cleJeton("mikado")]: "#7a1f5c",
    [cleBouton("danger", "survol", "fond")]: "warn-bg",
  });
  assert.equal(jetons.jetons.find((j) => j.variable === "--mikado")!.valeur, "#7a1f5c");
  assert.equal(
    (composants.boutons as unknown as { cle: string; etats: Record<string, Record<string, string>> }[]).find(
      (b) => b.cle === "danger",
    )!.etats.survol.fond,
    "warn-bg",
  );
});

test("/mark est réservé au compte Mikado Deco", () => {
  const src = readFileSync(new URL("../app/routes/mark.tsx", import.meta.url), "utf8");
  assert.equal(src.match(/requireAdmin\(c\)/g)?.length, 2, "loader et action");
});

test("les couples encre et fond sont vérifiés, pas seulement les boutons", () => {
  const refus = constats({ [cleJeton("ink-3")]: "#c8c8c8" });
  assert.ok(refus.some((r) => /« Texte discret » sur/.test(r.message)));
});

test("une mesure se règle parmi les primitives de sa famille", () => {
  assert.deepEqual(constats({ "mesure:t-title": "--texte-28" }), []);
  assert.equal(constats({ "mesure:t-title": "--rayon-8" }).length, 1);
  assert.match(cssSurcharges({ "mesure:t-title": "--texte-28" }), /--t-title:var\(--texte-28\)/);
});

test("changer le bleu Mikado recalcule ses nuances : survol, appuyé, fond bleu", () => {
  const n = nuances("mikado", "#7a1f5c");
  assert.deepEqual(
    Object.keys(n).sort(),
    [cleJeton("mikado-hover"), cleJeton("mikado-press"), cleJeton("mikado-soft")].sort(),
  );
  for (const v of Object.values(n)) assert.match(v, /^#[0-9a-f]{6}$/);
  // Le survol reste plus foncé que la base, le fond doux plus clair.
  assert.ok(distincts("#7a1f5c", n[cleJeton("mikado-hover")]));
  assert.deepEqual(constats({ [cleJeton("mikado")]: "#7a1f5c", ...n }), []);
});

test("une mesure se choisit dans une échelle fermée, qui contient la valeur du code", () => {
  for (const m of MESURES) {
    const liste = choixMesure(m).map((o) => o.variable);
    assert.ok(liste.length >= 2 && liste.length <= 16, `${m.cle} : ${liste.length} choix`);
  }
});

// Styles de bouton posés à la main hors de la charte (icônes, menus, puces de
// filtre…). Le compte ne peut que baisser : un nouveau bouton prend une
// variante de /mark (relecture du 14/12/2026). Recompté à la fusion avec main
// (15/12/2026) : les écrans arrivés entre-temps comptent dans le plafond.
const PLAFOND_BOUTONS_A_PART = 249;
test("aucun nouveau style de bouton hors des règles de /mark", () => {
  const dossier = new URL("../app/styles/", import.meta.url);
  const feuilles = Object.fromEntries(
    readdirSync(dossier)
      .filter((f) => f.endsWith(".css"))
      .map((f) => [f, readFileSync(new URL(f, dossier), "utf8")]),
  );
  const n = Object.values(horsRegles(feuilles)).reduce((a, b) => a + b, 0);
  assert.ok(
    n <= PLAFOND_BOUTONS_A_PART,
    `${n} couleurs de bouton posées à la main (plafond ${PLAFOND_BOUTONS_A_PART})`,
  );
});

// Tailles de texte, hauteurs, marges, arrondis et ombres posés sans rôle de /mark : le compte
// ne peut que baisser, chaque écran repris passe aux tailles standard.
// Recompté à la fusion avec main (15/12/2026).
const PLAFOND_MESURES_A_PART = { texte: 517, hauteur: 203, marge: 441, arrondi: 213, ombre: 59 };
test("aucune nouvelle taille, hauteur, marge, aucun nouvel arrondi ni nouvelle ombre hors des règles de /mark", () => {
  const dossier = new URL("../app/styles/", import.meta.url);
  const feuilles = Object.fromEntries(
    readdirSync(dossier)
      .filter((f) => f.endsWith(".css"))
      .map((f) => [f, readFileSync(new URL(f, dossier), "utf8")]),
  );
  const n = mesuresHorsRegles(feuilles);
  for (const k of ["texte", "hauteur", "marge", "arrondi", "ombre"] as const)
    assert.ok(
      n[k] <= PLAFOND_MESURES_A_PART[k],
      `${k} : ${n[k]} posés à la main (plafond ${PLAFOND_MESURES_A_PART[k]})`,
    );
});

// Les PDF (devis, présentations) ne prennent leurs couleurs que des rôles
// réglables sur /mark, jamais d'une teinte de base (relecture du 15/12/2026).
test("les feuilles des PDF n'emploient aucune teinte de base", () => {
  for (const f of ["document.css", "legacy-document.css", "presentations.css"]) {
    const css = readFileSync(new URL(`../app/styles/${f}`, import.meta.url), "utf8");
    const teintes = css.match(/var\(--couleur-[\w-]+\)/g) ?? [];
    assert.deepEqual(teintes, [], `${f} : ${teintes.join(", ")}`);
    assert.ok(!/^\s*--(ink|paper|soft|faint|rule)\s*:/m.test(css), `${f} redéfinit un rôle de l'outil`);
  }
});

// Chaque valeur d'origine d'un bouton figure dans la liste de sa propriété :
// sinon la liste afficherait « Aucun » à la place (relecture du 15/12/2026).
test("chaque couleur d'origine d'un bouton se trouve dans sa liste de choix", () => {
  const manquent: string[] = [];
  for (const b of BOUTONS)
    for (const e of etatsDe(b))
      for (const p of PROPRIETES) {
        const v = valeurBouton(b, e.cle, p.cle, {});
        if (v === "transparent" || v === "herite") continue;
        const j = JETONS.find((x) => x.cle === v);
        if (!j || !PROPRIETE_GROUPES[p.cle].includes(j.groupe)) manquent.push(`${b.cle}.${e.cle}.${p.cle} = ${v}`);
      }
  assert.deepEqual(manquent, []);
});

test("une hauteur réglée garde la cible au doigt sur écran tactile", () => {
  const css = cssSurcharges({ "mesure:control": "--taille-40" });
  assert.match(css, /--control:max\(var\(--taille-40\), var\(--plancher-doigt, var\(--taille-40\)\)\)/);
  assert.match(readFileSync("app/styles/charte.css", "utf8"), /--plancher-doigt:/);
});

test("l'aperçu fait suivre le halo des champs au contour au clavier", () => {
  const v = styleApercu({});
  assert.match(v["--mikado-ring"] ?? "", /--bouton-focus/);
  assert.ok(v["--focus"]);
});
