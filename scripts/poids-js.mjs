// Poids du JavaScript de chaque page de l'outil pro, au kilo-octet près
// (Cyril, 14/12/2026 : « trouver et mesurer chaque petit kilo-octet »).
//
//   npx react-router build && node scripts/poids-js.mjs [--json poids-js.json] [--detail /app/catalogue]
//                                                       [--budgets scripts/vitesse-budgets.json]
//
// Lit le manifeste que React Router écrit dans build/client/assets (routes,
// modules et imports statiques) et additionne, pour chaque page, les fichiers
// que le navigateur charge à la première ouverture : l'entrée, la racine, les
// mises en page parentes et la page. Les tailles sont données brutes, en gzip
// et en brotli (Vercel sert le brotli). Les modules chargés à la demande
// (import()) ne comptent pas : ils ne bloquent pas l'affichage.
//
// --detail <page> liste les fichiers de cette page, du plus lourd au plus léger.
// --budgets refuse (code 1) une page qui dépasse son plafond en Ko brotli.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { brotliCompressSync, gzipSync, constants } from "node:zlib";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith("--")) acc.push([a.slice(2), all[i + 1]]);
    return acc;
  }, []),
);

const CLIENT = "build/client";
const assets = join(CLIENT, "assets");
const manifestFile = readdirSync(assets).find((f) =>
  /^manifest-.*\.js$/.test(f),
);
if (!manifestFile) {
  console.error(
    "Manifeste introuvable : lancer d'abord npx react-router build.",
  );
  process.exit(2);
}
const manifest = JSON.parse(
  readFileSync(join(assets, manifestFile), "utf8")
    .replace(/^window\.__reactRouterManifest=/, "")
    .replace(/;?\s*$/, ""),
);

const sizes = new Map();
function size(file) {
  if (!sizes.has(file)) {
    const buf = readFileSync(join(CLIENT, file));
    sizes.set(file, {
      brut: buf.length,
      gzip: gzipSync(buf, { level: 9 }).length,
      brotli: brotliCompressSync(buf, {
        params: { [constants.BROTLI_PARAM_QUALITY]: 11 },
      }).length,
    });
  }
  return sizes.get(file);
}

const routes = manifest.routes;
function chain(id) {
  const out = [];
  for (let r = routes[id]; r; r = r.parentId ? routes[r.parentId] : null)
    out.unshift(r);
  return out;
}
/** Adresse lisible : les segments des parents mis bout à bout. */
function urlOf(id) {
  const parts = chain(id)
    .map((r) => r.path)
    .filter(Boolean);
  return "/" + parts.join("/").replace(/\/+/g, "/").replace(/^\/+/, "");
}

// Mises en page (une route parente qui a sa page d'index) : comptées dans leurs pages, pas seules.
const parents = new Set(
  Object.values(routes)
    .filter((r) => r.index)
    .map((r) => r.parentId),
);
parents.add("root");
const rows = [];
for (const [id, r] of Object.entries(routes)) {
  // Pages seulement : une route sans composant (API, fichier, webhook) n'envoie pas de JS.
  if (!r.hasDefaultExport || parents.has(id)) continue;
  const files = new Set([manifest.entry.module, ...manifest.entry.imports]);
  for (const c of chain(id)) {
    if (c.module) files.add(c.module);
    for (const f of c.imports ?? []) files.add(f);
  }
  const list = [...files].map((f) => ({ fichier: f, ...size(f) }));
  const total = list.reduce(
    (t, f) => ({
      brut: t.brut + f.brut,
      gzip: t.gzip + f.gzip,
      brotli: t.brotli + f.brotli,
    }),
    { brut: 0, gzip: 0, brotli: 0 },
  );
  rows.push({
    page: urlOf(id),
    route: id,
    fichiers: list.length,
    ...total,
    detail: list.sort((a, b) => b.brotli - a.brotli),
  });
}
rows.sort((a, b) => b.brotli - a.brotli);

const ko = (n) => (n / 1024).toFixed(1);
console.log(`Poids JS au premier chargement (${rows.length} pages), Ko :`);
console.log("brotli   gzip    brut  fichiers  page");
for (const r of rows)
  console.log(
    `${ko(r.brotli).padStart(6)} ${ko(r.gzip).padStart(6)} ${ko(r.brut).padStart(7)} ${String(r.fichiers).padStart(9)}  ${r.page}`,
  );

// Fichiers partagés : ceux que presque toutes les pages chargent.
const usage = new Map();
for (const r of rows)
  for (const f of r.detail)
    usage.set(f.fichier, (usage.get(f.fichier) ?? 0) + 1);
console.log(
  "\nFichiers les plus lourds (Ko brotli, nombre de pages qui les chargent) :",
);
[...usage.entries()]
  .map(([f, n]) => ({ f, n, ...size(f) }))
  .sort((a, b) => b.brotli - a.brotli)
  .slice(0, 15)
  .forEach((x) =>
    console.log(
      `${ko(x.brotli).padStart(6)}  ${String(x.n).padStart(3)} pages  ${x.f}`,
    ),
  );

if (args.detail) {
  const r = rows.find((x) => x.page === args.detail || x.route === args.detail);
  if (!r) console.error(`\nPage inconnue : ${args.detail}`);
  else {
    console.log(`\nDétail de ${r.page} (${r.route}) :`);
    for (const f of r.detail)
      console.log(`${ko(f.brotli).padStart(6)} Ko  ${f.fichier}`);
  }
}

if (args.json)
  writeFileSync(
    args.json,
    JSON.stringify(
      rows.map(({ detail, ...r }) => ({
        ...r,
        detail: detail.map((d) => [d.fichier, d.brotli]),
      })),
      null,
      2,
    ),
  );

let failed = 0;
if (args.budgets) {
  const budgets =
    JSON.parse(readFileSync(args.budgets, "utf8")).jsKoBrotli ?? {};
  for (const r of rows) {
    const max = budgets[r.page] ?? budgets["*"];
    if (max !== undefined && r.brotli / 1024 > max) {
      console.log(
        `\nDÉPASSEMENT  ${r.page} : ${ko(r.brotli)} Ko brotli pour ${max} Ko au plus`,
      );
      failed++;
    }
  }
  console.log(
    failed
      ? `\n${failed} page(s) au-dessus du budget JS.`
      : "\nBudgets JS respectés.",
  );
}
process.exit(failed ? 1 : 0);
