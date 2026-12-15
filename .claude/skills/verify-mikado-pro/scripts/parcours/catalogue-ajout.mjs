// Parcours « ajouter un produit du catalogue au devis ouvert », vue architecte.
// Sert de modèle pour écrire un autre parcours : rôles ARIA et noms accessibles,
// une capture avant et après, puis une seconde lecture (page du devis et base).
//
//   eval "$(.claude/skills/verify-mikado-pro/scripts/verif.sh env)"
//   node .claude/skills/verify-mikado-pro/scripts/parcours/catalogue-ajout.mjs [recherche] [produit]
//
// Défaut : recherche « vertigo », produit « Suspension Vertigo Ø 140 cm », finition « Cuivre ».
// Preuves dans $VERIF_PREUVES/catalogue-ajout/. Code de sortie 1 au premier écart.
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const A = process.env.VERIF_ARCHI;
if (!A) {
  console.error('VERIF_ARCHI manque : eval "$(.claude/skills/verify-mikado-pro/scripts/verif.sh env)"');
  process.exit(2);
}
const recherche = process.argv[2] ?? "vertigo";
const produit = process.argv[3] ?? "Suspension Vertigo Ø 140 cm";
const finition = "Cuivre";
const dossier = join(process.env.VERIF_PREUVES ?? "/tmp/mikado-preuves/verif", "catalogue-ajout");
mkdirSync(dossier, { recursive: true });
const journal = [];
const note = (l) => { journal.push(l); console.log(l); };
const echec = async (l) => { note(`ÉCHEC ${l}`); await fin(1); };
const echapper = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const sql = (q) => execFileSync("psql", [process.env.DATABASE_URL, "-tAc", q], { encoding: "utf8" }).trim();
const compte = (id) => Number(sql(`select (length(state)-length(replace(state,'${produit} - ${finition}','')))/length('${produit} - ${finition}') from "Quote" where id=${id}`));

const nav = await chromium.launch();
const page = await nav.newPage({ viewport: { width: 1440, height: 900 }, locale: "fr-BE" });
const erreurs = [];
page.on("pageerror", (e) => erreurs.push(e.message));
async function fin(code) {
  writeFileSync(join(dossier, "journal.txt"), journal.join("\n") + "\n");
  await nav.close();
  process.exit(code);
}

// 1. Le catalogue, filtré par la recherche.
await page.goto(`${A}/app/catalogue`, { waitUntil: "networkidle" });
await page.getByRole("searchbox", { name: "Rechercher" }).fill(recherche);
await page.waitForURL((u) => u.searchParams.get("q") === recherche);
await page.waitForLoadState("networkidle");
const ajouter = page.getByRole("button", { name: new RegExp(`^Ajouter ${echapper(produit)} au devis `) });
if (!(await ajouter.count())) await echec(`aucune carte « ${produit} » pour « ${recherche} »`);
const nomBouton = await ajouter.first().getAttribute("aria-label") ?? (await ajouter.first().innerText());
const devisLien = page.getByRole("link", { name: "Ouvrir le devis" });
const devisId = Number((await devisLien.first().getAttribute("href"))?.match(/quotes\/(\d+)/)?.[1]);
if (!devisId) await echec("aucun devis ouvert dans la barre du catalogue");
const avant = compte(devisId);
note(`devis ouvert : ${devisId} ; lignes « ${produit} - ${finition} » en base avant : ${avant}`);
await page.screenshot({ path: join(dossier, "1-catalogue.png") });

// 2. Ajouter : la fenêtre de finition s'ouvre, on choisit, on confirme.
await ajouter.first().click();
const fenetre = page.getByRole("dialog", { name: `Finition de ${produit}` });
await fenetre.waitFor();
await fenetre.getByRole("button", { name: finition, exact: true }).click();
const confirmer = fenetre.getByRole("button", { name: /^Ajouter dans / });
const piece = (await confirmer.innerText()).replace(/^Ajouter dans /, "");
await page.screenshot({ path: join(dossier, "2-finition.png") });
await confirmer.click();
await fenetre.waitFor({ state: "hidden" });
await page.waitForLoadState("networkidle");
await page.screenshot({ path: join(dossier, "3-apres-ajout.png") });
note(`ajout confirmé : ${nomBouton} ; finition ${finition} ; pièce « ${piece} »`);

// 3. Seconde lecture : la base, puis la page du devis.
const apres = compte(devisId);
note(`lignes en base après : ${apres}`);
if (apres !== avant + 1) await echec(`la base devait gagner une ligne (${avant} -> ${apres})`);
await page.goto(`${A}/app/quotes/${devisId}`, { waitUntil: "networkidle" });
const ligne = page.getByRole("spinbutton", { name: `Quantité ${produit} - ${finition}` });
if (!(await ligne.count())) await echec(`la page du devis ${devisId} ne montre pas la ligne`);
await ligne.first().scrollIntoViewIfNeeded();
await page.screenshot({ path: join(dossier, "4-devis.png") });
writeFileSync(join(dossier, "4-devis.aria.txt"), (await page.locator("main").ariaSnapshot()) + "\n");
if (erreurs.length) await echec(`erreurs JS : ${erreurs.join(" | ")}`);
note(`OK : la ligne est dans le devis ${devisId} (page et base). Preuves : ${dossier}`);
await fin(0);
