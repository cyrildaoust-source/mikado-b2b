// Capture d'une page de Mikado Pro : capture d'écran, arbre ARIA, erreurs de console.
//
//   node .claude/skills/verify-mikado-pro/scripts/capture.mjs <url> <nom> [--format ordi|ipad|tel|tel-320] [--clic "<sélecteur>"]
//
// Écrit dans $VERIF_PREUVES (défaut /tmp/mikado-preuves/verif) :
//   <nom>.png  capture pleine page (deviceScaleFactor 1 : pour toi ; 2 pour Cyril avec --nette)
//   <nom>.aria.txt  arbre ARIA de <main> (ou du body), lisible sans image
//   <nom>.json  adresse finale, statut HTTP, titre, erreurs de console et de page
// Code de sortie 1 si la page répond en erreur, change d'adresse ou lève une erreur JS.
import { chromium, devices } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [url, nom, ...rest] = process.argv.slice(2);
if (!url || !nom) {
  console.error('Usage : capture.mjs <url> <nom> [--format ordi|ipad|tel|tel-320] [--clic "<sélecteur>"] [--nette]');
  process.exit(2);
}
const opt = (k) => { const i = rest.indexOf(`--${k}`); return i < 0 ? undefined : rest[i + 1] ?? "1"; };
const FORMATS = {
  ordi: { viewport: { width: 1440, height: 900 } },
  ipad: { ...devices["iPad Mini"], viewport: { width: 820, height: 1180 } },
  tel: devices["iPhone 13"],
  "tel-320": { ...devices["iPhone SE"], viewport: { width: 320, height: 568 } },
};
const format = opt("format") ?? "ordi";
const dossier = process.env.VERIF_PREUVES ?? "/tmp/mikado-preuves/verif";
mkdirSync(dossier, { recursive: true });

const navigateur = await chromium.launch();
const ctx = await navigateur.newContext({
  ...FORMATS[format],
  locale: "fr-BE",
  ...(rest.includes("--nette") && !FORMATS[format].deviceScaleFactor ? { deviceScaleFactor: 2 } : {}),
});
const page = await ctx.newPage();
const erreurs = [];
page.on("console", (m) => m.type() === "error" && erreurs.push(`console: ${m.text()}`));
page.on("pageerror", (e) => erreurs.push(`page: ${e.message}`));
const rep = await page.goto(url, { waitUntil: "networkidle" });
const clic = opt("clic");
if (clic) {
  await page.locator(clic).first().click();
  await page.waitForTimeout(400);
}
const racine = (await page.locator("main").count()) ? page.locator("main").first() : page.locator("body");
const aria = await racine.ariaSnapshot();
await page.screenshot({ path: join(dossier, `${nom}.png`), fullPage: true });
writeFileSync(join(dossier, `${nom}.aria.txt`), aria + "\n");
const fiche = {
  demande: url,
  finale: page.url(),
  statut: rep?.status() ?? null,
  titre: await page.title(),
  format,
  clic: clic ?? null,
  erreurs,
};
writeFileSync(join(dossier, `${nom}.json`), JSON.stringify(fiche, null, 2) + "\n");
await navigateur.close();

const redirige = new URL(fiche.finale).pathname !== new URL(url).pathname;
console.log(`${nom} : ${fiche.statut} ${fiche.finale}${redirige ? " (redirigée)" : ""}, ${erreurs.length} erreur(s) -> ${join(dossier, nom)}.{png,aria.txt,json}`);
for (const e of erreurs) console.log(`  ${e}`);
process.exit((fiche.statut ?? 500) >= 400 || redirige || erreurs.length ? 1 : 0);
