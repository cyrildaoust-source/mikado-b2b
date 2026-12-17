// Vitesse de chaque page de l'outil pro, côté architecte et côté Mikado Deco
// (Cyril, 14/12/2026 : « comment tu peux améliorer un truc que tu ne peux pas
// mesurer ? »).
//
//   node scripts/mesure-vitesse.mjs [--base http://localhost:3001] [--admin http://localhost:3000]
//                                   [--pages /app,/app/catalogue] [--formats tel,ordi] [--runs 1]
//                                   [--budgets scripts/vitesse-budgets.json] [--sortie vitesse]
//
// Deux mesures par page, sur les serveurs de démo (scripts/mesure-vitesse-complet.sh) :
//  1. Lighthouse, ouverture à froid : note de performance, premier affichage (FCP),
//     plus grand élément affiché (LCP), temps où la page ne répond pas aux clics (TBT),
//     décalages (CLS), Ko de JavaScript et Ko au total. « tel » est le profil mobile de
//     Lighthouse (4G lente, processeur ralenti 4 fois), « ordi » son profil bureau.
//  2. Serveur : temps de réponse de la page (HTML) et de ses données lors d'un clic dans
//     l'outil (adresse « .data » de React Router), médiane de 5 appels après un appel
//     de mise en route.
//
// Écrit <sortie>.md (tableau), <sortie>.json et les rapports Lighthouse en HTML dans
// <sortie>-rapports/. Avec --budgets, code de sortie 1 si une page dépasse un plafond.
//
// Mesure de laboratoire : elle compare une version à la précédente sur la même
// machine. La vitesse vécue par les architectes est dans Vercel Speed Insights.
import { chromium } from "playwright";
import lighthouse, { desktopConfig } from "lighthouse";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith("--")) acc.push([a.slice(2), all[i + 1]]);
    return acc;
  }, []),
);

// Les pages qu'une architecte ouvre le plus, puis celles du compte Mikado Deco.
const PAGES_ARCHI = [
  "/app",
  "/app/catalogue",
  "/app/catalogue/:fiche",
  "/app/devis",
  "/app/quotes/:devis",
  "/app/quotes/:devis/moodboard",
  "/app/marques",
  ...(process.env.ARCHITECT_SAMPLES === "true" ? ["/app/echantillons"] : []),
  "/app/carnets",
  ...(process.env.ARCHITECT_SAMPLES === "true" ? ["/app/echantillons?onglet=selection"] : []),
  "/app/compte",
];
const PAGES_ADMIN = [
  "/app",
  "/app/activite",
  "/app/statistiques",
  "/app/devis",
  "/app/commandes",
  "/app/a-facturer",
  "/app/utilisateurs",
  "/app/marques",
];

const sortie = args.sortie ?? "vitesse";
const runs = Number(args.runs ?? 1);
const formats = (args.formats ?? "tel,ordi").split(",");
const only = args.pages ? args.pages.split(",") : null;
const targets = [];
if (args.base !== "-")
  targets.push([
    "architecte",
    args.base ?? "http://localhost:3001",
    PAGES_ARCHI,
  ]);
if (args.admin && args.admin !== "-")
  targets.push(["mikado", args.admin, PAGES_ADMIN]);

const PORT = 9333;
const browser = await chromium.launch({
  args: [`--remote-debugging-port=${PORT}`],
});

// Une fiche et un devis réels de la base de démo.
async function firstId(base, path, re) {
  const p = await browser.newPage();
  await p
    .goto(base + path, { waitUntil: "domcontentloaded" })
    .catch(() => null);
  const hrefs = await p
    .locator("a[href]")
    .evaluateAll((as) => as.map((a) => a.getAttribute("href")));
  await p.close();
  return hrefs.map((h) => h?.match(re)?.[1]).find(Boolean);
}
const archi = targets.find((t) => t[0] === "architecte");
const fiche = archi
  ? await firstId(archi[1], "/app/catalogue", /^\/app\/catalogue\/(\d+)/)
  : null;
const devis = archi
  ? await firstId(archi[1], "/app/devis", /^\/app\/quotes\/(\d+)/)
  : null;
for (const t of targets)
  t[2] = t[2]
    .filter(
      (x) =>
        (fiche || !x.includes(":fiche")) && (devis || !x.includes(":devis")),
    )
    .filter((x) => !only || only.includes(x))
    .map((x) => x.replace(":fiche", fiche).replace(":devis", devis));

const median = (xs) => {
  const s = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  return s.length ? s[Math.floor((s.length - 1) / 2)] : NaN;
};

async function serverTime(url) {
  const once = async () => {
    const t = performance.now();
    const r = await fetch(url, { redirect: "manual" });
    await r.arrayBuffer();
    return { ms: performance.now() - t, status: r.status };
  };
  await once();
  const xs = [];
  let status = 0;
  for (let i = 0; i < 5; i++) {
    const r = await once();
    xs.push(r.ms);
    status = r.status;
  }
  return { ms: median(xs), status };
}

/** Adresse des données d'une page lors d'un clic dans l'outil (React Router 7). */
function dataUrl(url) {
  const u = new URL(url);
  u.pathname =
    u.pathname === "/"
      ? "/_root.data"
      : u.pathname.replace(/\/$/, "") + ".data";
  return u.toString();
}

mkdirSync(`${sortie}-rapports`, { recursive: true });
const results = [];
for (const [vue, base, pages] of targets) {
  for (const path of pages) {
    const url = base + path;
    const html = await serverTime(url);
    const data = await serverTime(dataUrl(url));
    for (const format of formats) {
      const all = [];
      let report = null;
      for (let i = 0; i < runs; i++) {
        const r = await lighthouse(
          url,
          {
            port: PORT,
            output: "html",
            onlyCategories: ["performance"],
            logLevel: "error",
          },
          format === "ordi" ? desktopConfig : undefined,
        );
        const a = r.lhr.audits;
        const items = a["resource-summary"]?.details?.items ?? [];
        const bytes = (type) =>
          items.find((x) => x.resourceType === type)?.transferSize ?? NaN;
        // Les modules préchargés (modulepreload) sont classés « other » par Lighthouse :
        // le JavaScript se compte ici d'après l'adresse de chaque fichier.
        const requests = a["network-requests"]?.details?.items ?? [];
        const jsBytes = requests
          .filter((x) => /\.m?js$/.test(new URL(x.url).pathname))
          .reduce((t, x) => t + (x.transferSize ?? 0), 0);
        all.push({
          note: Math.round((r.lhr.categories.performance.score ?? 0) * 100),
          fcp: a["first-contentful-paint"].numericValue,
          lcp: a["largest-contentful-paint"].numericValue,
          tbt: a["total-blocking-time"].numericValue,
          cls: a["cumulative-layout-shift"].numericValue,
          si: a["speed-index"].numericValue,
          jsKo: jsBytes / 1024,
          // Fichier introuvable ou en erreur : la mesure ne vaut rien (ancien serveur, construction absente).
          erreurs: requests.filter((x) => (x.statusCode ?? 0) >= 400).length,
          totalKo: bytes("total") / 1024,
          requetes:
            items.find((x) => x.resourceType === "total")?.requestCount ?? NaN,
          finalUrl: r.lhr.finalDisplayedUrl,
        });
        report = r.report;
      }
      const pick = (k) => median(all.map((x) => x[k]));
      const row = {
        vue,
        page: path
          .replace(fiche ?? "\0", ":fiche")
          .replace(devis ?? "\0", ":devis"),
        format,
        note: pick("note"),
        fcp: pick("fcp"),
        lcp: pick("lcp"),
        tbt: pick("tbt"),
        cls: pick("cls"),
        si: pick("si"),
        jsKo: pick("jsKo"),
        totalKo: pick("totalKo"),
        requetes: pick("requetes"),
        erreurs: Math.max(...all.map((x) => x.erreurs)),
        serveurHtml: html.ms,
        serveurDonnees: data.ms,
        statut: html.status,
        // Le chemin demandé peut contenir un onglet. Vérifier l'adresse
        // complète à chaque passage, y compris si un paramètre disparaît.
        redirige: all.some(({ finalUrl }) => new URL(finalUrl).href !== new URL(url).href),
      };
      results.push(row);
      const name = `${vue}-${row.page.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "accueil"}-${format}`;
      writeFileSync(`${sortie}-rapports/${name}.html`, report);
      console.log(
        `${vue.padEnd(10)} ${format.padEnd(4)} ${row.page.padEnd(30)} note ${String(row.note).padStart(3)}  LCP ${Math.round(row.lcp)} ms  TBT ${Math.round(row.tbt)} ms  JS ${row.jsKo.toFixed(0)} Ko  serveur ${Math.round(row.serveurHtml)}/${Math.round(row.serveurDonnees)} ms`,
      );
    }
  }
}
await browser.close();

// Plafonds : par vue, format et page, ou « * » pour toutes les pages.
const failures = [];
if (args.budgets) {
  const b = JSON.parse(readFileSync(args.budgets, "utf8")).lighthouse ?? {};
  for (const r of results) {
    const rule = {
      ...b[r.format]?.["*"],
      ...b[r.format]?.[r.page],
    };
    const over = (k, label, unit) => {
      if (rule[k] !== undefined && r[k] > rule[k])
        failures.push(
          `${r.vue} ${r.format} ${r.page} : ${label} ${Math.round(r[k])} ${unit} pour ${rule[k]} ${unit} au plus`,
        );
    };
    if (rule.noteMin !== undefined && r.note < rule.noteMin)
      failures.push(
        `${r.vue} ${r.format} ${r.page} : note ${r.note} pour ${rule.noteMin} au moins`,
      );
    over("lcp", "LCP", "ms");
    over("tbt", "TBT", "ms");
    over("jsKo", "JavaScript", "Ko");
    if (rule.cls !== undefined && r.cls > rule.cls)
      failures.push(
        `${r.vue} ${r.format} ${r.page} : CLS ${r.cls.toFixed(3)} pour ${rule.cls} au plus`,
      );
    if (r.erreurs)
      failures.push(
        `${r.vue} ${r.format} ${r.page} : ${r.erreurs} fichier(s) en erreur pendant le chargement, mesure faussée`,
      );
    if (r.statut >= 400 || r.redirige)
      failures.push(
        `${r.vue} ${r.page} : la page répond ${r.statut}${r.redirige ? " et renvoie ailleurs" : ""}, mesure faussée`,
      );
  }
}

const ms = (x) => (Number.isFinite(x) ? `${Math.round(x)}` : "–");
const lines = [
  "## Vitesse de l'outil pro (mesure de laboratoire)",
  "",
  "Lighthouse, ouverture à froid. tel : 4G lente et processeur ralenti 4 fois ; ordi : profil bureau. Serveur : réponse de la page (HTML) et de ses données lors d'un clic dans l'outil, médiane de 5 appels.",
  "",
  "| Vue | Page | Format | Note | FCP ms | LCP ms | TBT ms | CLS | JS Ko | Total Ko | Requêtes | Serveur HTML ms | Serveur données ms |",
  "|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
  ...results.map(
    (r) =>
      `| ${r.vue} | \`${r.page}\` | ${r.format} | ${r.note} | ${ms(r.fcp)} | ${ms(r.lcp)} | ${ms(r.tbt)} | ${r.cls.toFixed(3)} | ${r.jsKo.toFixed(0)} | ${r.totalKo.toFixed(0)} | ${r.requetes} | ${ms(r.serveurHtml)} | ${ms(r.serveurDonnees)} |`,
  ),
  "",
  failures.length
    ? `**${failures.length} dépassement(s) de budget :**\n\n${failures.map((f) => `- ${f}`).join("\n")}`
    : args.budgets
      ? "Budgets respectés."
      : "",
];
writeFileSync(`${sortie}.md`, lines.join("\n") + "\n");
writeFileSync(`${sortie}.json`, JSON.stringify(results, null, 2));
if (failures.length) {
  console.log(`\n${failures.length} dépassement(s) :`);
  for (const f of failures) console.log(`  ${f}`);
}
process.exit(failures.length ? 1 : 0);
