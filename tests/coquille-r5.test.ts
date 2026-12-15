// Coquille et système partagé, relecture 5 (15/12/2026, lot A) : ces tests
// refusent le retour des défauts 1, 2, 4, 11, 13, 15, 17, 18, 19, 22, 27 et
// 30. Le contraste des onglets (défaut 6) est dans tests/contrast.test.ts.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { bestHits, bestRank, byRank, nameRank, orderGroups } from "../app/components/ui/palette-rank";
import { kpiColumns, kpiEmpty } from "../app/components/ui/kpi-card";
import { morePages } from "../app/components/shell/ProNav";
import { navSections } from "../app/components/shell/sections";

const read = (p: string) => readFileSync(p, "utf8");
function* walk(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else if (p.endsWith(".tsx")) yield p;
  }
}

test("barre du catalogue : noms du devis et de la pièce entiers, barre repliable", () => {
  const src = read("app/routes/app.catalogue._index.tsx");
  const dock = src.slice(src.indexOf('className={`catalogue-dock'), src.indexOf("dock-status"));
  assert.doesNotMatch(dock, /data-coupe-admise/);
  assert.match(dock, /aria-expanded=\{!folded\}/);
  const css = read("app/styles/design.css");
  assert.match(css, /\.catalogue-dock \.dock-pick > \.dock-pick-trigger strong \{[^}]*white-space: normal;[^}]*\}/s);
  assert.match(css, /-webkit-line-clamp: none;/);
  assert.match(css, /var\(--dock-h/);
  // Relecture 7, défaut 2 : plus de menu fait main en <details>.
  assert.doesNotMatch(dock, /<details|<summary/);
  assert.match(dock, /<PopoverTrigger asChild>/);
  assert.match(dock, /<DropdownMenuRadioGroup value=\{room\.id\}/);
  const prix = read("app/components/PriceViewMenu.tsx");
  assert.doesNotMatch(prix, /<details|<summary/);
  assert.match(prix, /<DropdownMenuRadioGroup/);
});

test("palette : titre et sous-titre entiers, liste remise en haut à chaque frappe", () => {
  const src = read("app/components/ui/CommandPalette.tsx");
  const row = src.slice(src.indexOf("function Row("), src.indexOf("export function CommandPalette"));
  assert.doesNotMatch(row, /line-clamp|truncate/);
  assert.match(src, /list\.scrollTop = 0/);
});

test("palette : début de mot avant milieu de mot, groupes dans un ordre fixe", () => {
  assert.equal(nameRank("Verpan", "verpan"), 0);
  assert.equal(nameRank("Verpan", "Ver"), 1);
  assert.equal(nameRank("Maison Coghen", "cog"), 2);
  assert.equal(nameRank("Bureau Flagey", "lag"), 4);
  assert.equal(bestRank(["Bureau Flagey", "Société civile"], "Ver"), 6);
  assert.equal(bestRank(["Bureau"], "serax", ["Serax"]), 3);
  // Relecture 6, défaut 17 : « Verpan » dans une ligne du devis (début de
  // mot) passe avant « cuisine ouverte » dans le titre (milieu de mot).
  const ouverte = bestRank(["Penthouse, cuisine ouverte"], "Ver");
  const verpan = bestRank(["Bureau Flagey"], "Ver", ["Verpan"]);
  assert.ok(verpan < ouverte);
  const groups = orderGroups([
    { id: "marques" },
    { id: "produits" },
    { id: "devis" },
    { id: "commandes" },
  ]);
  assert.deepEqual(groups.map((g) => g.id), ["devis", "commandes", "marques", "produits"]);
  assert.deepEqual(byRank(["b", "a", "c"], (x) => (x === "c" ? 0 : 1)), ["c", "b", "a"]);
});

test("palette : une entité nommée par la saisie passe en tête (relecture 7, défaut 1)", () => {
  // « Verpan » : 7 devis et 4 commandes la citent dans leur contenu ; la
  // marque dont c'est le nom exact monte dans « Meilleur résultat ».
  const hits = [
    ...Array.from({ length: 7 }, (_, i) => ({ key: `devis-${i}`, group: "devis", rank: bestRank(["Maison"], "Verpan", ["Verpan"]) })),
    ...Array.from({ length: 4 }, (_, i) => ({ key: `commande-${i}`, group: "commandes", rank: bestRank(["Loft"], "Verpan", ["Verpan"]) })),
    { key: "marque-Verpan", group: "marques", rank: bestRank(["Verpan"], "Verpan") },
    { key: "produit-1", group: "produits", rank: bestRank(["Panthella"], "Verpan", ["Verpan"]) },
  ];
  assert.deepEqual(bestHits(hits), ["marque-Verpan"]);
  // Début de nom : la marque d'abord, puis les produits ; trois au plus.
  const ver = [
    { key: "devis-1", group: "devis", rank: bestRank(["Cuisine ouverte"], "Ver") },
    { key: "produit-1", group: "produits", rank: bestRank(["Verre soufflé"], "Ver") },
    { key: "marque-Verpan", group: "marques", rank: bestRank(["Verpan"], "Ver") },
    { key: "produit-2", group: "produits", rank: bestRank(["Vertigo"], "Ver") },
    { key: "produit-3", group: "produits", rank: bestRank(["Verso"], "Ver") },
  ];
  assert.deepEqual(bestHits(ver), ["marque-Verpan", "produit-1", "produit-2"]);
  // Un devis n'y monte que sur un nom ou un numéro exact.
  assert.deepEqual(bestHits([{ key: "devis-1", group: "devis", rank: bestRank(["Maison Coghen"], "Maison") }]), []);
  assert.deepEqual(bestHits([{ key: "devis-1", group: "devis", rank: bestRank(["Maison", "D-2026-014"], "d-2026-014") }]), ["devis-1"]);
  // Le reste garde l'ordre fixe des groupes, sans les lignes montées.
  const src = read("app/components/ui/CommandPalette.tsx");
  assert.match(src, /\{ id: "meilleur", keys: best \},\s*\.\.\.orderGroups\(/);
  assert.match(src, /\.filter\(rest\)/);
});

test("chiffres de largeur fixe : jamais sur un texte qui porte un nom ou un numéro", () => {
  const NAME = /\{[^}]*\b(name|clientName|client|customer|firm|owner|title|project|vendor|vendors|number)\b[^}]*\}/;
  const bad: string[] = [];
  for (const f of walk("app")) {
    const s = read(f);
    for (const m of s.matchAll(/<(\w+)[^<>]*className=[^<>]*\btabular-nums\b[^<>]*>/g)) {
      // Balise sans contenu, ou coupée par la flèche (=>) d'un attribut.
      if (m[0].endsWith("/>") || m[0].endsWith("=>")) continue;
      const rest = s.slice(m.index! + m[0].length, m.index! + m[0].length + 400);
      const close = rest.indexOf(`</${m[1]}>`);
      if (NAME.test(close >= 0 ? rest.slice(0, close) : rest)) bad.push(`${f}:${s.slice(0, m.index).split("\n").length}`);
    }
  }
  assert.deepEqual(bad, []);
});

test("listes : le nom en titre, le numéro dessous (Devis, À facturer, Commandes, tiroir)", () => {
  const af = read("app/routes/app.a-facturer.tsx");
  assert.doesNotMatch(af, /\{r\.number\}<\/span> · \{r\.project\}/);
  assert.match(af, /<SheetTitle className="break-words">\{r\.project\}<\/SheetTitle>/);
  const orders = read("app/routes/app.commandes.tsx");
  assert.match(orders, /\{p\.title \|\| p\.number \|\| `#\$\{p\.quoteId\}`\}/);
});

test("« Plus » du téléphone : seulement les pages absentes de la barre d'onglets", () => {
  const sections = navSections({ admin: true, canQuote: true, showroom: false });
  assert.deepEqual(
    morePages(sections).map((p) => p.label),
    ["À facturer", "Commandes", "Parrainage", "Activité", "Échantillons", "Marques", "Matières"],
  );
});

test("menu du compte : Réglages n'y est plus, il reste dans la barre latérale", () => {
  const nav = read("app/components/shell/ProNav.tsx");
  const menu = nav.slice(nav.indexOf("function AccountMenu("), nav.indexOf("function Avatar("));
  assert.doesNotMatch(menu, /\/app\/reglages/);
  assert.match(nav, /function SettingsLink/);
});

test("chiffres clés : carte vide compacte, jamais de carte seule sur une rangée", () => {
  assert.equal(kpiEmpty(true, [0, 0, 0]), true);
  assert.equal(kpiEmpty(true, [0, 1, 0]), false);
  assert.equal(kpiEmpty(true, undefined), false);
  assert.equal(kpiEmpty(false, [0, 0]), false);
  // Aucune largeur où n cartes laissent une rangée incomplète : à chaque palier,
  // le nombre de colonnes divise n (5 : grille de six, 3 + 2).
  assert.doesNotMatch(kpiColumns(3), /grid-cols-2/);
  assert.match(kpiColumns(4), /min-\[360px\]:grid-cols-2 lg:grid-cols-4/);
  assert.match(kpiColumns(5), /sm:grid-cols-6/);
  const src = read("app/components/ui/kpi-card.tsx");
  assert.match(src, /const curve = !!trend && trend\.length > 1 && !empty;/);
});

test("lien « Aller au contenu » : premier arrêt, vers <main id=\"contenu\"> sur chaque page", () => {
  const app = read("app/routes/app.tsx");
  assert.match(app, /<SkipLink \/>\s*\{presentation/);
  assert.match(app, /href="#contenu"/);
  const files = [...walk("app/routes")].filter((f) => /\/app\.[^/]*\.tsx$/.test(f));
  files.push("app/components/dashboard/AdminHome.tsx", "app/components/dashboard/Dashboard.tsx", "app/components/Editor.tsx");
  for (const f of files)
    for (const m of read(f).matchAll(/<main\b[^>]*>/g)) assert.match(m[0], /id="contenu"/, f);
});
