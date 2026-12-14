// Scan d'accessibilité axe-core (WCAG 2.2 AA) des pages admin et architecte.
//
//   npm run audit:a11y -- --admin http://localhost:3101 [--archi http://localhost:3103]
//                         [--largeurs 320,390,1440] [--sortie /tmp/audit-a11y.json]
//
// Les serveurs tournent en démo : l'admin par défaut, l'architecte avec
// APP_DEMO_AS=<adresse d'une architecte>. Sans --archi, les pages architecte
// passent sur le serveur admin. Code de sortie 1 s'il reste une violation
// « serious » ou « critical » (constat 22 de l'audit du 14/12/2026).
import { chromium } from "playwright";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith("--")) acc.push([a.slice(2), all[i + 1]?.startsWith("--") ? "1" : (all[i + 1] ?? "1")]);
    return acc;
  }, []),
);
if (!args.admin) {
  console.error("Usage : npm run audit:a11y -- --admin http://localhost:3101 [--archi http://localhost:3103]");
  process.exit(2);
}
const WIDTHS = (args.largeurs ?? "320,390,1440").split(",").map(Number);
const axeSource = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const BLOQUANT = new Set(["serious", "critical"]);

const PAGES = {
  admin: ["/app", "/app/devis", "/app/commandes", "/app/a-facturer", "/app/activite", "/app/utilisateurs",
    "/app/parrainage", "/app/echantillons", "/app/carnets", "/app/marques", "/app/matieres",
    "/app/catalogue", "/app/quotes/:devis", "/app/quotes/:devis/moodboard", "/app/quotes/:devis/carnet"],
  archi: ["/app", "/app/devis", "/app/catalogue", "/app/catalogue/:fiche", "/app/selection",
    "/app/quotes/:devis", "/app/quotes/:devis/moodboard", "/app/carnets", "/app/marques", "/app/compte"],
};

const browser = await chromium.launch();

/** Premier devis et première fiche de la liste, pour les pages à identifiant. */
async function ids(base) {
  const page = await browser.newPage();
  const first = async (path, selector, re) => {
    await page.goto(base + path, { waitUntil: "networkidle" });
    const href = await page.$eval(selector, (a) => a.getAttribute("href")).catch(() => null);
    return href?.match(re)?.[1] ?? null;
  };
  const devis = await first("/app/devis", 'a[href^="/app/quotes/"]', /\/app\/quotes\/(\d+)/);
  const fiche = await first("/app/catalogue", 'a[href^="/app/catalogue/"]', /\/app\/catalogue\/(\d+)/);
  await page.close();
  return { devis, fiche };
}

const results = [];
for (const [role, base] of [["admin", args.admin], ["archi", args.archi ?? args.admin]]) {
  const { devis, fiche } = await ids(base);
  const paths = PAGES[role]
    .filter((p) => (!p.includes(":devis") || devis) && (!p.includes(":fiche") || fiche))
    .map((p) => p.replace(":devis", devis).replace(":fiche", fiche));
  for (const width of WIDTHS) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
    for (const path of paths) {
      const page = await ctx.newPage();
      const entry = { role, width, path, violations: [] };
      try {
        await page.goto(base + path, { waitUntil: "networkidle", timeout: 45000 });
        await page.addScriptTag({ content: axeSource });
        entry.violations = await page.evaluate(async (tags) => {
          const r = await window.axe.run(document, { runOnly: { type: "tag", values: tags } });
          return r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length, exemple: v.nodes[0]?.target.join(" ") }));
        }, TAGS);
      } catch (e) {
        entry.error = String(e).slice(0, 200);
      }
      results.push(entry);
      const grave = entry.violations.filter((v) => BLOQUANT.has(v.impact));
      console.log(
        `${role.padEnd(5)} ${String(width).padStart(4)} ${path.padEnd(32)} ` +
          (entry.error ? `ERREUR ${entry.error}` : `${entry.violations.length} violation(s), ${grave.length} grave(s)`) +
          grave.map((v) => `\n      ${v.impact} ${v.id} ×${v.nodes} (${v.exemple})`).join(""),
      );
      await page.close();
    }
    await ctx.close();
  }
}
await browser.close();

if (args.sortie) writeFileSync(args.sortie, JSON.stringify(results, null, 1));
const graves = results.flatMap((r) => r.violations.filter((v) => BLOQUANT.has(v.impact)));
const erreurs = results.filter((r) => r.error).length;
console.log(`\n${results.length} vues, ${graves.length} violation(s) grave(s), ${erreurs} page(s) en erreur.`);
process.exit(graves.length || erreurs ? 1 : 0);
