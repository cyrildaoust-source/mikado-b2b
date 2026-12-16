// Cyril, 14/12/2026, sur le tiroir « Menu » de tablette et téléphone : un gris
// sale, un texte trop gros, un espace entre la barre blanche et le panneau,
// un écart plus grand avant « Parrainage ». Les règles du tiroir venaient de
// six feuilles qui se contredisaient. Elles vivent maintenant dans une seule,
// navigation.css ; et l'outil n'a plus de pied de page : les mentions, les
// conditions et la langue sont dans « Mon compte ».
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fichiers } from "./_fichiers";

const css = fichiers("app/styles", /\.css$/);
const code = fichiers("app", /\.tsx$/);

test("tiroir : ses règles (.menu-open) sont toutes dans navigation.css", () => {
  const ailleurs = css
    .filter(({ path }) => !path.endsWith("navigation.css"))
    // pro.css, app.css, refonte.css : admin Shopify intégrée, sans tiroir.
    .filter(({ path }) => !/\/(pro|app|refonte)\.css$/.test(path))
    .filter(({ text }) => /menu-open|\.pro-nav-menu\[open\]/.test(text))
    .map(({ path }) => path);
  assert.deepEqual(ailleurs, []);
});

test("tiroir : le menu natif et React ouvrent le même panneau sur mobile", () => {
  const nav = readFileSync("app/styles/navigation.css", "utf8");
  assert.match(nav, /@media \(max-width: 1180px\) \{\s*\.pro-nav:is\(\.menu-open, :where\(:has\(details\.pro-nav-menu\[open\]\)\)\) \{/);
  const panneau = /& \.pro-nav-links \{([^}]*)\}/.exec(nav)?.[1] ?? "";
  assert.match(panneau, /display: grid/);
  assert.match(panneau, /background: var\(--surface\)/);
  assert.match(panneau, /box-shadow: none/);
  assert.doesNotMatch(nav, /background: var\(--ground\);\n\s*\}\n\s*& \.pro-nav-links/);
});

test("tiroir : les sous-pages n'ajoutent aucune marge (même pas partout)", () => {
  for (const { path, text } of css) {
    for (const m of text.matchAll(/\.nav-sub \{([^}]*)\}/g)) {
      const margin = /margin:\s*([^;]+);/.exec(m[1])?.[1];
      if (margin) assert.equal(margin.trim(), "0", `${path} : .nav-sub { margin: ${margin} }`);
    }
  }
});

test("pied de page : aucune page de l'outil n'en a, Mon compte a les liens légaux", () => {
  const app = readFileSync("app/routes/app.tsx", "utf8");
  assert.doesNotMatch(app, /<footer|ProFooter|LangSwitch/);
  const compte = readFileSync("app/routes/app.compte.tsx", "utf8");
  for (const lien of ['href="/conditions"', 'href="/mentions-legales"', "href={SALES_TERMS_URL}"])
    assert.ok(compte.includes(lien), `Mon compte : ${lien}`);
  // La langue : le formulaire de Mon compte (audit du 15/12/2026) ou LangSwitch.
  assert.ok(/<LangSwitch|action="\/langue"/.test(compte), "Mon compte : choix de la langue");
});

test("pied de page : le choix de la langue n'est que sur les pages publiques et Mon compte", () => {
  const publiques = /\/(connexion|mot-de-passe-oublie|nouveau-mot-de-passe\.\$token|parrainage\.\$code|invitation\.\$token|app\.compte)\.tsx$|SignupPage\.tsx$|LangSwitch\.tsx$/;
  const fautifs = code
    .filter(({ text }) => text.includes("<LangSwitch"))
    .filter(({ path }) => !publiques.test(path))
    .map(({ path }) => path);
  assert.deepEqual(fautifs, []);
});
