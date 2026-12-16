import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BOUTONS, PROPRIETES, etatsDe, varBouton } from "../app/domain/regles";

// Fidélité des règles de /mark (relecture du 14/12/2026) : on pose une couleur
// repérable dans chaque variable --bouton-*, on force le survol et l'appui
// dans un vrai navigateur, et chaque bouton de l'outil doit afficher la
// valeur de son état. Un sélecteur plus précis qui écraserait un état se voit
// ici, alors que le compte des couleurs en dur ne le verrait pas.

const DOSSIER = new URL("../app/styles/", import.meta.url);

/** ensemble.css avec ses @import recopiés : la feuille que charge l'outil. */
function feuille(nom = "ensemble.css"): string {
  return readFileSync(new URL(nom, DOSSIER), "utf8").replace(/@import\s+"\.\/([^"]+)";/g, (_, f: string) => feuille(f));
}

/** Couleur repérable et unique pour la n-ième variable. */
const reperes = new Map<string, string>();
let n = 0;
for (const b of BOUTONS)
  for (const e of etatsDe(b))
    for (const p of PROPRIETES) {
      n++;
      const r = 20 + ((n * 37) % 200);
      const g = 20 + ((n * 91) % 200);
      const bl = 20 + ((n * 53) % 200);
      reperes.set(varBouton(b.cle, e.cle, p.cle), `rgb(${r}, ${g}, ${bl})`);
    }

const PAGE = `<!doctype html><html><head><style>${feuille("critique.css")}</style><style>${feuille()}</style><style>
:root{${[...reperes].map(([k, v]) => `${k}:${v}`).join(";")}}
*{transition:none!important;animation:none!important}
</style></head><body><div class="pro-app"><main>
<span class="mk-logo-pro">Pro</span>
<button id="principal" class="primary">Créer</button>
<a id="principal-lien" class="button primary" href="#x">Ouvrir</a>
<button id="pdf" class="primary pdf-action">Préparer le PDF</button>
<button id="inscription" class="primary signup-submit">Créer mon compte</button>
<button id="secondaire">Annuler</button>
<button id="tertiaire" class="tertiary">Filtrer</button>
<button id="danger" class="danger">Supprimer</button>
<table class="class-table"><tbody><tr><td class="row-actions"><form>
<button id="tableau-secondaire">Enregistrer</button>
<button id="tableau-principal" class="primary">Ajouter</button>
<button id="tableau-danger" class="danger">Supprimer</button>
</form></td></tr></tbody></table>
<div class="account-block"><p>Écris à <a id="lien" href="#l">shop</a>.</p></div>
<table><tbody><tr><td>Voir <a id="lien-tableau" href="#t">la fiche</a></td></tr></tbody></table>
<span id="pastille" class="badge">Brouillon</span>
<nav class="account-tabs"><a id="onglet" href="#o">Cabinet</a><a id="onglet-choisi" href="#c" aria-current="page">Équipe</a></nav>
<div class="cp"><a id="accepter" class="cp-to-accept" href="#a">Accepter</a></div>
<label class="champ"><input id="champ" value="Villa"></label>
<label class="champ" data-erreur><input id="champ-erreur" aria-invalid="true" value="x"></label>
<div class="modal-actions"><button id="fenetre-danger" class="danger">Supprimer</button></div>
</main></div></body></html>`;

const CAS: [string, string][] = [
  ["principal", "principal"],
  ["principal-lien", "principal"],
  ["pdf", "principal"],
  ["inscription", "principal"],
  ["secondaire", "secondaire"],
  ["tertiaire", "tertiaire"],
  ["danger", "danger"],
  ["tableau-secondaire", "secondaire"],
  ["tableau-principal", "principal"],
  ["tableau-danger", "danger"],
  ["fenetre-danger", "danger"],
  ["accepter", "principal"],
];
const PSEUDO: ReadonlyMap<string, string[]> = new Map(Object.entries({
  repos: [],
  survol: ["hover"],
  appuye: ["hover", "active"],
}));

async function navigateur() {
  try {
    const { chromium } = await import("playwright");
    return await chromium.launch();
  } catch {
    return null;
  }
}

test("chaque bouton de l'outil affiche la règle de /mark dans chaque état", async (t) => {
  const b = await navigateur();
  if (!b) {
    t.skip("pas de navigateur Playwright sur cette machine");
    return;
  }
  try {
    const page = await b.newPage({ viewport: { width: 1440, height: 900 } });
    await page.setContent(PAGE);
    const marque = await page.$eval(".mk-logo-pro", (el) => {
      const c = getComputedStyle(el);
      return { fond: c.backgroundColor, texte: c.color };
    });
    for (const p of ["fond", "texte"] as const) {
      assert.equal(marque[p], reperes.get(varBouton("principal", "repos", p)), `Logo Pro : ${p}`);
    }
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("DOM.enable");
    await cdp.send("CSS.enable");
    const { root } = await cdp.send("DOM.getDocument");
    const ecarts: string[] = [];
    for (const [id, variante] of CAS) {
      const bouton = BOUTONS.find((x) => x.cle === variante)!;
      const { nodeId } = await cdp.send("DOM.querySelector", {
        nodeId: root.nodeId,
        selector: `#${id}`,
      });
      for (const e of etatsDe(bouton)) {
        await cdp.send("CSS.forcePseudoState", {
          nodeId,
          forcedPseudoClasses: PSEUDO.get(e.cle) ?? [],
        });
        const vu = await page.$eval(`#${id}`, (el) => {
          const c = getComputedStyle(el);
          return { fond: c.backgroundColor, texte: c.color };
        });
        for (const p of ["fond", "texte"] as const) {
          const attendu = reperes.get(varBouton(variante, e.cle, p))!;
          if (vu[p] !== attendu)
            ecarts.push(`#${id} (${variante}, ${e.nom.toLowerCase()}) : ${p} ${vu[p]} au lieu de ${attendu}`);
        }
      }
      await cdp.send("CSS.forcePseudoState", {
        nodeId,
        forcedPseudoClasses: [],
      });
    }
    // Liens dans une phrase : soulignés de la couleur de leur règle, même sous une règle d'écran.
    const lien = BOUTONS.find((x) => x.cle === "lien")!;
    for (const id of ["lien", "lien-tableau"]) {
      const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector: `#${id}` });
      for (const e of etatsDe(lien)) {
        await cdp.send("CSS.forcePseudoState", { nodeId, forcedPseudoClasses: PSEUDO.get(e.cle) ?? [] });
        const vu = await page.$eval(`#${id}`, (el) => {
          const c = getComputedStyle(el);
          return { ligne: c.textDecorationLine, trait: c.textDecorationColor };
        });
        const attendu = reperes.get(varBouton("lien", e.cle, "filet"))!;
        if (vu.ligne !== "underline" || vu.trait !== attendu)
          ecarts.push(
            `#${id} (lien, ${e.nom.toLowerCase()}) : ${vu.ligne} ${vu.trait} au lieu de underline ${attendu}`,
          );
      }
      await cdp.send("CSS.forcePseudoState", { nodeId, forcedPseudoClasses: [] });
    }
    // Champs : au repos, en saisie et refusé, fond, texte et bordure de leur règle.
    for (const [id, etat, pseudo] of [
      ["champ", "repos", []],
      ["champ", "focus", ["focus"]],
      ["champ-erreur", "erreur", []],
    ] as const) {
      const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector: `#${id}` });
      await cdp.send("CSS.forcePseudoState", { nodeId, forcedPseudoClasses: [...pseudo] });
      const vu = await page.$eval(`#${id}`, (el) => {
        const c = getComputedStyle(el);
        return { fond: c.backgroundColor, texte: c.color, filet: c.borderTopColor };
      });
      for (const p of ["fond", "texte", "filet"] as const) {
        const attendu = reperes.get(varBouton("champ", etat, p))!;
        if (vu[p] !== attendu) ecarts.push(`#${id} (champ, ${etat}) : ${p} ${vu[p]} au lieu de ${attendu}`);
      }
      await cdp.send("CSS.forcePseudoState", { nodeId, forcedPseudoClasses: [] });
    }
    // Pastilles et onglets sans bordure : le filet de leur règle se pose en trait intérieur.
    for (const [id, cle] of [
      ["pastille", varBouton("pastille", "neutre", "filet")],
      ["onglet", varBouton("selection", "repos", "filet")],
      ["onglet-choisi", varBouton("selection", "choisi", "filet")],
    ] as const) {
      const ombre = await page.$eval(`#${id}`, (el) => getComputedStyle(el).boxShadow);
      if (!ombre.includes(reperes.get(cle)!)) ecarts.push(`#${id} : filet ${ombre} sans ${reperes.get(cle)}`);
    }
    assert.deepEqual(ecarts, []);
  } finally {
    await b.close();
  }
});
