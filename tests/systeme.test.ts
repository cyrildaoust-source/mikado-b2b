// Système de design partagé, relecture 2 (15/12/2026) : un seul composant par
// besoin. Ces tests refusent le retour d'une seconde variante.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fichiers } from "./_fichiers";
import { STATUS_CLASS, ALERT_STATUS } from "../app/components/StatusBadge";
import { dateListe, formatDate } from "../app/lib/dates";
import { readSort, sortRows } from "../app/components/lists/Sort";
import { readScope } from "../app/components/ui/CommandPalette";

const ecrans = [...fichiers("app/routes", /\.tsx$/), ...fichiers("app/components", /\.tsx$/)];
/** Documents imprimés (PDF, présentation) : hors de l'interface. */
const DOCUMENTS = /(ui\/table\.tsx|QuoteDocument|LegacyQuoteDocument|ClientProposal|documents\/)/;
const rel = (p: string) => p.replace(/\\/g, "/");

test("système : jamais de champ de date natif, le DateInput (Popover + Calendar)", () => {
  const natifs = ecrans.filter((f) => /type=["{]?["']?date["'}]/.test(f.text)).map((f) => rel(f.path));
  assert.deepEqual(natifs, []);
});

test("système : l'anneau de focus suit :focus-visible, jamais :focus seul", () => {
  const tw = ecrans
    .filter((f) => /\bfocus:(ring|outline|border|shadow)/.test(f.text))
    .map((f) => rel(f.path));
  assert.deepEqual(tw, [], "focus-visible:ring… à la place de focus:ring…");
  const css = fichiers("app/styles", /\.css$/).flatMap((f) =>
    f.text
      .split("\n")
      .map((l, i) => [l, i + 1] as const)
      .filter(([l]) => /(?<!\():focus(?=[\s,{])/.test(l))
      .map(([, i]) => `${rel(f.path)}:${i}`),
  );
  assert.deepEqual(css, []);
});

test("système : un seul en-tête de tableau (TableHead), pas de <th> à la main", () => {
  const th = ecrans
    .filter((f) => !DOCUMENTS.test(rel(f.path)))
    .filter((f) => /<th\b(?![^>]*scope="(colgroup|row)")/.test(f.text))
    .map((f) => rel(f.path));
  assert.deepEqual(th, []);
});

test("système : un seul tri, par l'en-tête ; plus de menu « Trier par »", () => {
  const menus = ecrans.filter((f) => /Trier par :|SortMenu|SortBar/.test(f.text)).map((f) => rel(f.path));
  assert.deepEqual(menus, []);
  assert.deepEqual(readSort("projet-asc", undefined, ["projet", "date"]), { key: "projet", dir: "asc" });
  assert.deepEqual(readSort("projet-asc"), { key: "date", dir: "desc" });
  const rows = sortRows([{ n: "Zoé" }, { n: "émile" }, { n: "Anne" }], { key: "n", dir: "asc" }, (r) => r.n);
  assert.deepEqual(rows.map((r) => r.n), ["Anne", "émile", "Zoé"]);
});

test("système : une seule carte de chiffre clé (KpiCard) dans l'admin", () => {
  // L'accueil et le parrainage de l'architecte gardent leur propre bandeau.
  const ARCHITECTE = /(dashboard\/Dashboard|referral\/ReferralParts)\.tsx$/;
  const autres = ecrans
    .filter((f) => !ARCHITECTE.test(rel(f.path)))
    .filter((f) => /className=["`{][^"`}]*\b(dash-stat|ref-stat|admin-kpi)\b/.test(f.text))
    .map((f) => rel(f.path));
  assert.deepEqual(autres, []);
});

test("système : badges de statut doux, l'orange réservé aux alertes", () => {
  for (const [k, cls] of Object.entries(STATUS_CLASS)) {
    assert.ok(!/text-\(--surface\)|text-white|text-primary-foreground/.test(cls), `${k} : fond plein`);
    assert.ok(!/\bborder-\(/.test(cls), `${k} : contour à la place du fond léger`);
    assert.equal(/--warn/.test(cls), ALERT_STATUS.has(k as never), `${k} : orange hors alerte`);
  }
  assert.notEqual(STATUS_CLASS.invoiced, STATUS_CLASS.late);
});

test("système : un seul format de date par contexte", () => {
  const now = new Date("2026-12-15T10:00:00Z");
  assert.equal(formatDate("2026-11-25", "fiche", { now, locale: "fr-BE" }), "25 nov.");
  assert.equal(formatDate("2027-01-01", "fiche", { now, locale: "fr-BE" }), "1 janv. 2027");
  assert.equal(dateListe("2026-12-14", now, "fr-BE"), "hier");
  assert.equal(dateListe("2026-11-25", now, "fr-BE"), "25 nov.");
  assert.match(formatDate("2026-12-01T13:05:00Z", "journal", { now, locale: "fr-BE" }), /1 déc\.,? 14:05/);
  // Les écrans ne formatent plus une date à la main.
  const SANS = /(DateField|ui\/calendar|documents\/|QuoteDocument|activity\/Journal|Dashboard\.tsx|AdminHome\.tsx|PaymentTerms|AccountHero|ActivityFeed|reparer|selection|pratique|catalogue\.\$id|Activity\.tsx)/;
  const main = ecrans
    .filter((f) => !SANS.test(rel(f.path)))
    .filter((f) => /toLocaleDateString\(|toLocaleString\([^)]*\{[^}]*(day|month)/.test(f.text))
    .map((f) => rel(f.path));
  assert.deepEqual(main, [], "formatDate() de app/lib/dates.ts");
});

test("palette : un préfixe limite la recherche à un type", () => {
  assert.equal(readScope("m: hay", true).scope?.type, "marques");
  assert.equal(readScope("m: hay", true).term, "hay");
  assert.equal(readScope("c: AAI", false).scope, undefined, "commandes : équipe seulement");
  assert.equal(readScope("Maison", true).term, "Maison");
  const src = readFileSync("app/components/ui/CommandPalette.tsx", "utf8");
  assert.ok(!/\[cmdk-item\]\]:h-/.test(src), "hauteur fixe d'une ligne : min-h");
});
