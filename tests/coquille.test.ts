// Coquille et système partagé, relecture 3 (15/12/2026, lot A) : ces tests
// refusent le retour des défauts 4, 5, 9, 11, 14, 20, 26 et 31.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { fichiers } from "./_fichiers";
import { dropDoubleDot, translate } from "../app/i18n/core";
import { richTranslate } from "../app/i18n/react";
import { formatDate } from "../app/lib/dates";

const now = new Date("2026-12-15T10:00:00Z");
const fiche = (d: string) => formatDate(d, "fiche", { now, locale: "fr-BE" });
const read = (p: string) => readFileSync(p, "utf8");
const DOUBLE = /[^.]\.\.(?!\.)/;

test("dates : une date abrégée en fin de phrase ne donne jamais « .. »", () => {
  assert.equal(fiche("2026-11-23"), "23 nov.");
  for (const [src, vars] of [
    ["Contresignature en retard depuis le {v1}.", { v1: fiche("2026-11-23") }],
    ["Payé le {v1}.", { v1: fiche("2026-12-15") }],
    // Variable vide entre la date et le point (« le {v3}{v4}. »).
    ["Émise le {v3}{v4}.", { v3: fiche("2026-11-29"), v4: "" }],
  ] as const) {
    const out = translate("fr", src, vars);
    assert.doesNotMatch(out, DOUBLE, out);
    assert.match(out, /\.$/);
  }
  assert.equal(translate("fr", "Payé le {v1}.", { v1: fiche("2026-12-15") }), "Payé le 15 déc.");
  // Les points de suspension et une phrase sans abréviation restent intacts.
  assert.equal(translate("fr", "Envoi de {v1}…", { v1: "3 photos" }), "Envoi de 3 photos…");
  assert.equal(translate("fr", "Payé le {v1}.", { v1: "lundi" }), "Payé le lundi.");
  assert.equal(dropDoubleDot("etc...", "."), ".");
});

test("dates : le texte riche (tx) ne double pas le point non plus, même imbriqué", () => {
  const inner = richTranslate("fr", "Payé le {v1}.", { v1: fiche("2026-12-15") });
  const node = richTranslate("fr", "{v1} Facture {v2} émise par Mikado Deco le {v3}{v4}.", {
    v1: createElement("strong", null, inner),
    v2: "FAC/2026/0541",
    v3: fiche("2026-11-29"),
    v4: false,
  });
  const html = renderToStaticMarkup(createElement("p", null, node));
  assert.doesNotMatch(html.replace(/<[^>]+>/g, ""), DOUBLE, html);
  assert.match(html, /Payé le 15 déc\.<\/strong> Facture/);
  assert.match(html, /le 29 nov\.<\/p>$/);
});

test("états vides : un seul composant (EmptyState sur shadcn Empty)", () => {
  // Zones de dépôt de photos du devis et du mood board : pas des états vides.
  const DEPOT = /(components\/Editor\.tsx|MoodBoardEditor\.tsx)$/;
  const ecrans = [...fichiers("app/routes", /\.tsx$/), ...fichiers("app/components", /\.tsx$/)];
  const restes = ecrans
    .filter((f) => !DEPOT.test(f.path.replace(/\\/g, "/")) && /className=["`{][^"`}]*\bempty-state\b/.test(f.text))
    .map((f) => f.path);
  assert.deepEqual(restes, [], "<EmptyState> de ~/components/ui/empty");
  const devis = read("app/routes/app.devis.tsx");
  assert.match(devis, /Effacer les filtres/, "la recherche vide de Devis propose « Effacer les filtres »");
});

test("placeholders : nettement plus clairs que la valeur, par un jeton", () => {
  for (const f of ["input", "textarea", "command", "native-select"]) {
    const src = read(`app/components/ui/${f}.tsx`);
    assert.doesNotMatch(src, /placeholder:text-muted-foreground\b/, f);
    assert.match(src, /placeholder:text-\(--ink-placeholder\)/, f);
  }
  assert.match(read("app/styles/ecrans.css"), /--ink-placeholder:/);
});

test("KPI : une colonne sous 360 px, libellé sur deux lignes au plus", () => {
  const src = read("app/components/ui/kpi-card.tsx");
  assert.match(src, /if \(n === 3\) return "grid-cols-1 sm:grid-cols-3"/);
  assert.match(src, /line-clamp-2/);
});

test("voile des fenêtres : aucune gouttière réservée pendant le verrouillage", () => {
  const css = read("app/styles/coquille.css");
  assert.match(css, /html:has\(> body\[data-scroll-locked\]\)\s*\{[^}]*scrollbar-gutter:\s*auto/);
});

test("barre latérale : pied aligné sur la navigation, menu du compte complet, sans langue", () => {
  const nav = read("app/components/shell/ProNav.tsx");
  assert.match(nav, /border-t border-border py-2",\s*rail \? "items-center px-2" : "px-3"/);
  assert.match(nav, /user\.email/);
  assert.match(nav, /t\("Admin"\)/);
  assert.match(nav, /\/deconnexion/);
  assert.doesNotMatch(nav, /LangSwitch/);
});

test("palette : correspondance exacte en tête, compteur, filet clair", () => {
  const src = read("app/components/ui/CommandPalette.tsx");
  // Relecture 6, défaut 17 : groupes dans un ordre fixe (tests/coquille-r5.test.ts).
  assert.match(src, /orderGroups\(/);
  assert.match(src, /résultats/);
  assert.match(src, /border-t border-border px-3 py-2/);
});

test("recherche : le placeholder long se raccourcit au lieu d'être coupé", () => {
  assert.match(read("app/components/ui/search-field.tsx"), /Rechercher…/);
});
