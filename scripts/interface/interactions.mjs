import { filtrerPieces } from "../filtre-pieces.mjs";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { fit } from "./parcours.mjs";
import { basculerPieces, ouvrirGalerie } from "./pieces.mjs";

// Une police « optional » peut être chargée en mémoire, mais ne jamais être
// dessinée sur la première page. Lire les glyphes utilisés par Chromium.
async function headingFonts(browser, urls) {
  const page = await browser.newPage({ locale: "fr-BE", serviceWorkers: "block" });
  try {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("DOM.enable");
    await cdp.send("CSS.enable");
    const rendered = async (selector) => {
      await page.locator(selector).first().waitFor();
      await page.evaluate(() => document.fonts.ready);
      const { root } = await cdp.send("DOM.getDocument");
      const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector });
      const { fonts } = await cdp.send("CSS.getPlatformFontsForNode", { nodeId });
      return fonts.filter((font) => font.glyphCount > 0).map((font) => font.postScriptName).sort();
    };
    let cold;
    await page.route(/\.woff2$/, async (route) => {
      if (cold) await new Promise((resolve) => setTimeout(resolve, 800));
      await route.continue();
    });
    for (const [url, selector, expected] of [
      [urls.architecte + "/app/compte", ".account-hero h1", "Inter"],
      [urls.architecte + "/app/catalogue/221", ".product-info h1", "Inter"],
      [urls.admin + "/app/admin", "main h1", "CormorantGaramond"],
      [urls.admin + "/app/marques", ".mk-brand-title a > span", "Inter"],
    ]) {
      cold = true;
      await page.goto(url);
      const first = await rendered(selector);
      cold = false;
      await page.reload();
      assert.deepEqual(first, await rendered(selector), `Police différente après actualisation de ${url}`);
      assert.ok(first.some((name) => name.startsWith(expected)), `${url} · ${selector} · ${first.join(", ")}`);
    }
  } finally {
    await page.close();
  }
}

async function paginate(page, origin, mobile) {
  await page.goto(origin + "/app/devis?q=Osier", { waitUntil: "networkidle" });
  const nav = page.locator('[data-slot="pagination"]');
  const links = () => page.locator(".project-open").evaluateAll((nodes) => nodes.map((el) => el.href));
  const all = [];

  for (let i = 1; i <= 3; i++) {
    await nav.locator('[aria-current="page"]').filter({ hasText: String(i) }).waitFor({ state: "attached" });
    if (mobile) {
      assert.equal(await nav.locator(".page-position").innerText(), `Page ${i} / 3`);
    } else {
      const current = nav.locator('[aria-current="page"]');
      const colors = await current.evaluate((el) => {
        const { backgroundColor, color } = getComputedStyle(el);
        return { backgroundColor, color };
      });
      assert.notEqual(colors.backgroundColor, "rgba(0, 0, 0, 0)");
      assert.notEqual(colors.backgroundColor, colors.color);
    }
    const ids = await links();
    assert.equal(ids.length, i === 3 ? 10 : 25);
    all.push(...ids);
    assert.equal(await page.locator(".project-list [data-slot=collapsible-trigger][aria-expanded=true]").count(), 0);
    await fit(page.locator("main"));
    assert.equal(await nav.locator('[rel="prev"]').count(), Number(i !== 1));
    const next = nav.locator('[rel="next"]');
    assert.equal(await next.count(), Number(i !== 3));
    if (i === 3) break;
    if (mobile) await next.tap();
    else if (i === 1) await next.click();
    else await next.press("Enter");
    await page.waitForURL((u) => u.searchParams.get("page") === String(i + 1) && u.searchParams.get("q") === "Osier");
    await page.locator("#devis:focus").waitFor();
  }
  assert.equal(new Set(all).size, 60);
  await page.goBack();
  await page.locator('[aria-current="page"][data-slot="pagination-link"]').filter({ hasText: "2" }).waitFor({ state: "attached" });
  assert.deepEqual(await links(), all.slice(25, 50));
  await page.reload();
  assert.deepEqual(await links(), all.slice(25, 50));
}

async function adminNavigation(page, origin, mobile) {
  await page.goto(origin + "/app", { waitUntil: "networkidle" });
  assert.equal(page.url(), origin + "/app/admin");
  const bar = page.locator(".architect-nav");
  assert.equal(await bar.locator(".architect-logo").getAttribute("href"), "/app/admin");
  assert.equal(await bar.locator('form[action="/app/changer-de-vue"], form[action="/app?index"]').count(), 0);
  assert.equal(await bar.getByRole("button", { name: /Vue architecte|Nouveau devis/ }).count(), 0);

  const menu = page.locator(mobile ? "[data-navigation]" : ".architect-pages");
  const primary = ["/app/admin", "/app/utilisateurs", "/app/commandes", "/app/a-facturer", "/app/demandes", "/app/devis"];
  const paths = (links) => links.evaluateAll((nodes) => nodes.map((link) => link.pathname + link.search));

  if (mobile) {
    await page.locator("button.pro-nav-toggle").tap();
  } else {
    await page.keyboard.press("Tab");
    await page.locator(".architect-nav button:focus").filter({ hasText: "Aller au contenu" }).press("Enter");
    await page.locator("main:focus").waitFor();
    assert.deepEqual(await paths(menu.locator(":scope > a")), primary);
    await menu.locator("summary").press("Enter");
    await menu.locator(".action-menu").getByRole("link", { name: "Activité" }).waitFor();
    await page.keyboard.press("Escape");
    await menu.locator("details:not([open]) > summary:focus").waitFor();
  }

  const access = menu.getByRole("link", { name: "Accès", exact: true });
  await access.waitFor();
  const links = await paths(menu.locator("a"));
  assert.deepEqual(links.slice(0, primary.length), primary);
  assert.equal(new Set(links).size, links.length);
  assert.deepEqual(new Set(links.slice(primary.length)), new Set([
    "/app?vue=projets", "/app/statistiques", "/app/activite", "/app/parrainage", "/app/echantillons", "/app/marques", "/app/matieres",
  ]));
  assert.equal(await menu.locator('a[href="/mark"]').count(), 0);
  assert.equal(await menu.getByRole("button", { name: "Personnaliser le menu", includeHidden: true }).count(), 1);
  assert(await access.evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight));

  if (mobile) await access.tap();
  else {
    await menu.getByRole("link", { name: "Administration", exact: true }).focus();
    await page.keyboard.press("Tab");
    assert(await access.evaluate((el) => document.activeElement === el));
    await page.keyboard.press("Enter");
  }

  await page.waitForURL(origin + "/app/utilisateurs");

  if (mobile) await menu.waitFor({ state: "hidden" });
  else await access.and(page.locator('[aria-current="page"]')).waitFor();

  if (mobile) {
    const address = page.locator(".access-people .person-identity small").first();
    const { copied, lines } = await address.evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      const copied = selection.toString();
      selection.removeAllRanges();
      const lines = new Map();
      for (const node of el.childNodes) {
        if (node.nodeType !== Node.TEXT_NODE) continue;
        range.selectNodeContents(node);
        const top = range.getBoundingClientRect().top;
        lines.set(top, (lines.get(top) ?? "") + node.textContent);
      }
      return { copied, lines: [...lines.values()] };
    });
    assert.match(copied, /^atelier\.osier\d+@example\.be$/);
    assert.deepEqual(lines, copied.split(/(?=@)/));
  }
  const profile = page.locator(".user-name a").first();
  const id = (await profile.getAttribute("href")).split("/").at(-1);
  await profile.click();
  await page.getByRole("link", { name: "Gérer l’accès", exact: true }).click();
  await page.waitForURL(origin + `/app/utilisateurs?compte=${id}#compte-${id}`);
  await page.locator("#compte-" + id).waitFor();
  await fit(page.locator("main"));

  if (mobile) await page.locator("button.pro-nav-toggle").tap();
  else await menu.locator("summary").press("Enter");
  const summary = menu.getByRole("link", { name: "Synthèse des projets", exact: true });
  if (mobile) await summary.tap();
  else await summary.press("Enter");
  await page.waitForURL(origin + "/app?vue=projets");
  if (mobile) await menu.waitFor({ state: "hidden" });
  await page.getByRole("heading", { name: "Synthèse des projets", level: 1 }).waitFor();
  await bar.locator('.architect-pages details a[href="/app?vue=projets"][aria-current="page"]').waitFor({ state: "attached" });
  await fit(page.locator("main"));
  const back = page.getByRole("main").getByRole("link", { name: "Administration", exact: true });
  if (mobile) await back.tap();
  else await back.press("Enter");
  await page.waitForURL(origin + "/app/admin");
  await page.locator("#daily-tasks").waitFor();

  if (mobile) await page.locator("button.pro-nav-toggle").tap();
  else await menu.locator("summary").press("Enter");
  const customize = menu.getByRole("button", { name: "Personnaliser le menu" });
  if (mobile) await customize.tap();
  else await customize.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Personnaliser le menu" });
  const check = await stableDialog(dialog, dialog.getByRole("button", { name: "Enregistrer" }));
  const selected = dialog.getByRole("checkbox", { checked: true });
  const count = await selected.count();
  await selected.first().click();
  assert.equal(await selected.count(), count - 1);
  await check("Retirer un raccourci déplace le menu");
  await dialog.getByRole("button", { name: "Par défaut" }).click();
  assert.equal(await selected.count(), count);
  await check("Rétablir les raccourcis déplace le menu");
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
}

async function adminPalette(page, mobile) {
  const dialog = page.getByRole("dialog", { name: "Rechercher" });
  const field = dialog.getByRole("combobox");

  const open = async () => {
    if (mobile) await page.locator(".architect-nav .nav-search").tap();
    else await page.keyboard.press("Control+k");

    await field.and(page.locator(":focus")).waitFor();
  };

  await open();
  await dialog.getByRole("option", { name: "Accès", exact: true }).waitFor();
  const check = await stableDialog(dialog, field);
  assert.equal(await dialog.getByRole("option", { name: /^(Accueil|Catalogue|Pièces détachées|Vue architecte|Nouveau devis)$/ }).count(), 0);
  await field.fill("Élodie Martin");
  await dialog.getByRole("group", { name: "Devis" }).getByRole("option", { name: /Maison Brugmann/ }).waitFor();
  await dialog.getByRole("group", { name: "Clients" }).getByRole("option", { name: /Élodie Martin/ }).waitFor();
  await check("Les résultats déplacent la recherche");

  // Même une référence connue ne doit proposer ni fiche ni recherche produit.
  const sku = "AND-EV8H-135557-A235FG6";
  await field.fill(sku);
  await dialog.getByRole("option", { name: /dans les accès/ }).filter({ hasText: sku }).waitFor();
  await check("La recherche change de taille en l’absence de résultats");
  assert.equal(await dialog.getByRole("group", { name: "Produits" }).count(), 0);
  await field.press("Escape");
  await dialog.waitFor({ state: "hidden" });

  const term = "Élodie + Léa & Co";

  for (const [path, label, key] of [
    ["/app/a-facturer", /dans les factures/, "End"],
    ["/app/utilisateurs", /dans les accès/, "Home"],
  ]) {
    await open();
    await field.fill(term);
    const shortcut = dialog.getByRole("option", { name: label }).filter({ hasText: term });
    await shortcut.waitFor();
    assert.equal(await dialog.getByRole("option").count(), 2);

    if (mobile) await shortcut.tap();
    else {
      await field.press(key);
      await shortcut.and(page.locator('[aria-selected="true"]')).waitFor();
      await field.press("Enter");
    }

    await page.waitForURL((u) => u.pathname === path && u.searchParams.get("q") === term);
    await dialog.waitFor({ state: "hidden" });
    assert.equal(await page.getByRole("main").getByRole("searchbox").inputValue(), term);
  }
}

async function adminLists(page, origin) {
  for (const [path, first, second] of [
    ["utilisateurs", "comptes", "statuts"],
    ["activite", "architectes", "journal"],
  ]) {
    await page.goto(origin + "/app/" + path + "?" + first + "=1&" + second + "=1", { waitUntil: "networkidle" });
    const nav = page.locator('[data-slot="pagination"]');
    assert.equal(await nav.count(), 2);
    for (const [index, target] of [first, second].entries()) {
      await nav.nth(index).locator('[rel="next"]').click();
      await page.waitForURL((u) => u.searchParams.get(target) === "2");
      assert.equal(new URL(page.url()).searchParams.get(first), "2");
      await page.locator("#" + (target === "journal" ? "act-journal" : target) + ":focus").waitFor();
      await fit(page.locator("main"));
    }
  }
  await page.goto(origin + "/app/utilisateurs?compte=1#compte-1");
  await page.locator("#compte-1").waitFor();
  assert.equal(await page.locator("#comptes > li").count() < 25, true);
}

async function stableDialog(dialog, action) {
  await action.waitFor();
  const positions = async () => {
    await fit(dialog);
    assert.ok(await dialog.evaluate((el) =>
      [el, el.querySelector(".modal-scroll, [cmdk-list]")].every((box) => box.scrollWidth <= box.clientWidth + 1)),
    "Défilement horizontal dans la fenêtre");
    const boxes = await Promise.all([dialog, dialog.locator("[data-slot=dialog-close]"), action].map((el) => el.boundingBox()));
    assert.ok(boxes.every((r) => r && r.y >= 0 && r.y + r.height <= dialog.page().viewportSize().height),
      "Fenêtre ou commande hors écran");
    return boxes;
  };
  const initial = await positions();
  return async (step) => assert.deepEqual(await positions(), initial, step);
}

async function adminBrand(page, origin, mobile) {
  await page.goto(origin + "/app/marques", { waitUntil: "networkidle" });
  const click = (el) => mobile ? el.tap() : el.click();
  await click(page.locator(".brand-edit-open").first());
  const dialog = page.getByRole("dialog");
  const save = dialog.getByRole("button", { name: "Enregistrer", exact: true });
  const check = await stableDialog(dialog, save);
  const logo = dialog.getByRole("button", { name: "Logo", exact: true });
  await click(logo);
  await dialog.locator(".brand-logo-edit").waitFor();
  await check("Afficher le logo déplace la fiche de marque");
  await click(logo);
  await dialog.locator(".brand-logo-edit").waitFor({ state: "hidden" });
  await check("Replier le logo déplace la fiche de marque");

  const links = dialog.locator('input[name="catalogueUrl"]');
  const count = await links.count();
  await click(dialog.getByRole("button", { name: "Ajouter un catalogue" }));
  await links.nth(count).waitFor();
  await dialog.locator("textarea[name=note]").fill("Renseignements disponibles en magasin. ".repeat(7));
  await check("Ajouter un catalogue et saisir une note déplace la fiche de marque");

  // Le serveur refuse le lien HTTP avant toute écriture.
  await links.nth(count).fill("http://exemple.invalid/" + "a".repeat(55));
  await click(save);
  await dialog.getByRole("status").filter({ hasText: /pas un lien https/ }).waitFor();
  await check("Une erreur sur le lien déplace le bouton Enregistrer");
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
}

async function adminCsv(page, origin, mobile) {
  const compare = page.getByRole("button", { name: "Comparer un CSV" });
  if (mobile) await compare.tap();
  else await compare.click();
  const dialog = page.getByRole("dialog", { name: "Comparer un CSV" });
  const check = await stableDialog(dialog, dialog.locator(".invoice-reconcile label"));
  // Retenir la requête pour mesurer l'état en cours, même sur la démo locale.
  let release;
  const pending = new Promise((resolve) => { release = resolve; });
  await page.route(origin + "/app/a-facturer.data*", async (route) => {
    await pending;
    await route.continue();
  }, { times: 1 });
  try {
    // Sans colonne de numéro, l'import est refusé avant le rapprochement.
    await dialog.locator('input[type="file"]').setInputFiles({
      name: "sans-numero.csv", mimeType: "text/csv", buffer: Buffer.from("Montant;Statut\n25;Payé"),
    });
    await dialog.getByRole("status").filter({ hasText: "Comparaison…" }).waitFor();
    await check("La comparaison déplace la commande de choix du CSV");
  } finally { release(); }
  await dialog.getByRole("alert").filter({ hasText: "Colonne du numéro de facture introuvable" }).waitFor();
  await check("Le refus du CSV déplace la fenêtre de comparaison");
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
}

async function adminForms(page, origin, mobile) {
  await page.goto(origin + "/app/demandes", { waitUntil: "networkidle" });
  const main = page.getByRole("main");
  const request = main.getByRole("listitem").filter({ hasText: "Fauteuil Osier" });
  const reply = request.getByRole("button", { name: /Répondre.*Zoé Leroy.*Fauteuil Osier/ });
  await request.getByRole("combobox", { name: "Statut" }).selectOption("answered");
  // Les espaces passent la validation native. Le serveur refuse avant tout envoi.
  await request.getByRole("textbox", { name: "Réponse" }).fill("   ");
  await reply.press("Enter");
  const dialog = page.getByRole("alertdialog");
  await dialog.getByRole("button", { name: "Envoyer la réponse" }).press("Enter");
  await dialog.waitFor({ state: "hidden" });
  await request.getByRole("alert").filter({ hasText: "Écrivez la réponse." }).waitFor();
  await reply.and(page.locator(":focus")).waitFor();
  await fit(main);

  await page.goto(origin + "/app/a-facturer?facture=7", { waitUntil: "networkidle" });
  const search = main.getByRole("search");
  const query = search.getByRole("searchbox");
  await query.fill("Facture introuvable");
  await query.press("Enter");
  await page.waitForURL((u) => u.searchParams.get("q") === "Facture introuvable");
  assert.equal(new URL(page.url()).searchParams.get("facture"), "7");
  await search.getByRole("status").filter({ hasText: "Résultats · 0" }).waitFor();
  assert(await query.evaluate((el) => el === document.activeElement));
  await fit(main);
  await query.fill("Autre client");
  await search.getByRole("button", { name: "Rechercher" }).press("Enter");
  await page.waitForURL((u) => u.searchParams.get("q") === "Autre client");
  await search.getByRole("link", { name: "Effacer" }).press("Enter");
  await page.waitForURL((u) => !u.searchParams.has("q"));
  await query.and(page.locator(":placeholder-shown")).waitFor();
  await adminCsv(page, origin, mobile);
  await adminBrand(page, origin, mobile);

  // La vue de gestion des échantillons requiert un compte admin identifié.
  await page.goto(origin + "/app/echantillons", { waitUntil: "networkidle" });
  await main.getByRole("heading", { name: "Échantillons", exact: true }).waitFor();
  await main.getByRole("link", { name: "Échantillons en main" }).waitFor();
  await fit(main);
}

async function rooms(page, origin, reduced) {
  await page.goto(origin + "/app/quotes/8", { waitUntil: "networkidle" });
  const order = () => page.locator(".quote-lot").evaluateAll((lots) => lots.map((el) => el.id));
  const initial = await order();
  assert.equal(initial.length, 3);
  const toggle = page.locator(".rooms-fold");
  const expanded = () => page.locator('.room-fold[aria-expanded="true"]').count();
  assert.equal(await expanded(), 0);
  assert.equal(await page.locator(".product-row:visible").count(), 0);
  await basculerPieces(toggle, true);
  assert.equal(await expanded(), initial.length);
  await basculerPieces(toggle, false);
  assert.equal(await expanded(), 0);
  const preview = page.locator(".room-tile").first();
  const image = await preview.locator("img").first().getAttribute("src");
  await preview.press("Enter");
  const heading = page.locator(".quote-lot").first().locator(".lot-heading:focus");
  await heading.waitFor();
  assert.equal(await preview.getAttribute("aria-pressed"), "true");
  assert.ok(await heading.evaluate((el) => {
    const box = el.getBoundingClientRect();
    return box.top >= 0 && box.bottom <= innerHeight;
  }), "Le focus doit suivre la pièce visible au clavier");
  assert.equal(await page.locator(".quote-lot:visible").count(), 3);
  assert.equal(await expanded(), 1);
  await ouvrirGalerie(page);
  await page.getByRole("button", { name: "Retour à la liste", exact: true }).press("Enter");
  await page.locator(".product-view-list").waitFor({ state: "detached" });
  assert.equal(await expanded(), 1);
  assert.equal(await preview.getAttribute("aria-pressed"), "true");
  await page.getByRole("button", { name: "Tout déplier", exact: true }).waitFor();
  const thumbnail = page.locator(".product-thumb:visible").first();
  await thumbnail.evaluate((el) => el.decode());
  assert.equal(await thumbnail.getAttribute("src"), image);
  await filtrerPieces(page);
  assert.equal(await page.locator(".quote-lot:visible").count(), 3);
  assert.equal(await expanded(), 1);
  await preview.click();
  await filtrerPieces(page, 0, false);
  assert.equal(await page.locator(".quote-lot:visible").count(), 1);
  const move = page.locator(".quote-lot:visible").first().locator(".room-move button").last();
  await move.click();
  const undo = page.locator("[data-sonner-toast] [data-action]");
  await undo.waitFor();
  assert.deepEqual(await order(), [initial[1], initial[0], initial[2]]);
  if (reduced) {
    assert.equal(await page.locator("[data-sonner-toast]").evaluate((el) => getComputedStyle(el).transitionDuration), "0s");
  }
  // Le premier enregistrement doit être terminé pour tester une annulation
  // qui part d’une version plus récente que le clic d’origine.
  const saved = page.locator(".sync-line").filter({ hasText: /^Enregistré le/ });
  await saved.waitFor();
  await page.keyboard.press("Alt+t");
  await page.locator("[data-sonner-toaster]:focus-within").waitFor({ state: "attached" });
  for (let i = 0; i < 3 && !(await undo.evaluate((el) => el === document.activeElement)); i++)
    await page.keyboard.press("Tab");
  await page.locator("[data-sonner-toast] [data-action]:focus").waitFor();
  await page.keyboard.press("Enter");
  await undo.waitFor({ state: "detached" });
  assert.deepEqual(await order(), initial);
  await saved.waitFor();
  await page.reload({ waitUntil: "networkidle" });
  assert.deepEqual(await order(), initial);
  assert.equal(await expanded(), 0);
  assert.equal(await page.locator(".product-row:visible").count(), 0);
  assert.equal(await page.locator(".sync-line.is-failed").count(), 0);
  await preview.click();
  assert.equal(await page.locator(".quote-lot:visible").count(), 3);
  await move.click();
  await undo.waitFor();
  await saved.waitFor();
  await page.locator('.breadcrumb a[href="/app/devis"]').first().click();
  await page.waitForURL((u) => u.pathname === "/app/devis");
  await page.locator("#devis").waitFor();
  await undo.waitFor({ state: "detached", timeout: 1500 });
}

async function practice(page, urls, mobile) {
  const overview = urls.architecte + "/app/pratique";
  const click = (element) => mobile ? element.tap() : element.click();
  const next = async (target) => {
    await click(page.locator(".pq-actions button[type=submit]"));
    await page.waitForURL((u) => u.searchParams.get("question") === target);
    assert.equal(await page.locator(".pq-form fieldset").count(), 1);
  };

  await page.goto(overview + "?bienvenue=1", { waitUntil: "networkidle" });
  await click(page.locator('[role="radio"][value="autre"]'));
  await page.locator('[name="professionOther"]').fill("Scénographe");
  await next("teamSize");
  const selected = page.locator('[role="radio"][value="2-5"]');
  await click(selected);
  assert(await selected.isChecked());
  const dot = await selected.locator("svg").evaluate((el) => getComputedStyle(el).fill);
  const action = await page.locator(".pq-actions button[type=submit]").evaluate((el) => getComputedStyle(el).backgroundColor);
  assert.notEqual(dot, action, "Une sélection doit se distinguer du bouton d’action");
  assert.notEqual(dot, "none");
  await next("projectTypes");
  for (const code of ["logements", "renovation"]) {
    const choice = page.locator('[role="checkbox"][value="' + code + '"]');
    if (!await choice.isChecked()) await click(choice);
  }
  await next("projectsPerYear");
  await click(page.locator('button[form="postpone"]'));
  await page.waitForURL((u) => u.pathname === "/app");

  await page.goto(overview, { waitUntil: "networkidle" });
  assert.equal(await page.locator(".pq-row").count(), 12);
  assert.equal(await page.locator(".pq-form").count(), 0);
  assert.match(await page.locator("#teamSize").innerText(), /2 à 5/);
  assert.match(await page.locator("#projectTypes").innerText(), /appartements, Rénovations/);
  assert.match(await page.locator(".pq-resume a").getAttribute("href"), /question=projectsPerYear/);
  await fit(page.locator("main"));
  await click(page.locator("#instagram"));
  await page.locator('[name="instagram"]').fill("!!");
  await click(page.locator(".pq-actions button[type=submit]"));
  await page.locator('.pq-form [role="alert"]').waitFor();
  await page.locator('[name="instagram"]').fill("studio.nord");
  await click(page.locator(".pq-actions button[type=submit]"));
  await page.locator("#instagram").waitFor();
  await page.reload();
  assert.match(await page.locator("#instagram").innerText(), /@studio\.nord/);
  assert.match(await page.locator("#profession").innerText(), /Scénographe/);

  await page.goto(urls.admin + "/app/pratique?compte=1");
  await page.locator(".pq-summary").waitFor();
  assert.match(await page.locator(".pq-summary").innerText(), /@studio\.nord/);
  assert.equal(await page.locator("main form").count(), 0);
}

export async function whiteboard(page, origin, mobile) {
  await page.goto(origin + "/app/carnets", { waitUntil: "networkidle" });
  const reports = [];
  page.on("request", (req) => {
    if (!req.url().endsWith("/csp-report")) return;
    const report = req.postDataJSON()["csp-report"];
    if (report?.["violated-directive"] === "font-src") reports.push(report["blocked-uri"]);
  });
  const create = page.locator('main button[value="create"]');
  if (mobile) await create.tap();
  else await create.press("Enter");
  const board = page.locator(".cn-whiteboard canvas.interactive");
  await board.waitFor();
  const rect = await board.boundingBox();
  assert(rect && rect.width > 250 && rect.height > 300);
  const x = rect.x + rect.width / 2;
  const y = rect.y + rect.height / 2;
  const save = () => page.waitForResponse((response) =>
    response.url().endsWith("/api") && response.request().postData()?.includes('"save-page"'));
  const check = async (response, count) => {
    assert.equal(response.status(), 200);
    const { scene } = response.request().postDataJSON().content;
    assert.equal(scene.elements.filter((e) => e.type === "rectangle").length, count);
    assert.match(scene.preview, /^data:image/);
  };

  const rectangle = page.locator('label:has([data-testid="toolbar-rectangle"])');
  // Playwright ne propose que tap() pour le tactile. Utiliser Chromium
  // pour vérifier un tracé continu au doigt, y compris après rechargement.
  const drawByTouch = async (cy) => {
    await rectangle.tap();
    const touch = await page.context().newCDPSession(page);

    try {
      for (const [type, touchPoints] of [
        ["touchStart", [{ x: x - 55, y: cy - 45 }]],
        ["touchMove", [{ x, y: cy }]],
        ["touchMove", [{ x: x + 55, y: cy + 45 }]],
        ["touchEnd", []],
      ]) await touch.send("Input.dispatchTouchEvent", { type, touchPoints });
    } finally {
      await touch.detach();
    }
  };
  const first = save();

  if (mobile) await drawByTouch(y);
  else {
    await rectangle.click();
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 170, y + 100, { steps: 6 });
    await page.mouse.up();
  }
  await check(await first, 1);
  await page.reload({ waitUntil: "domcontentloaded" });
  await board.waitFor();
  await page.locator('.cn-whiteboard [data-testid="toolbar-selection"]').waitFor({ state: "attached" });
  const second = save();

  if (mobile) await drawByTouch(y + 125);
  else {
    await page.mouse.click(x, y);
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.press("ControlOrMeta+d");
  }
  await check(await second, 2);
  assert.deepEqual(reports, [], "Police de tableau blanc non locale");
}

async function resizeCatalogue(page, origin) {
  await page.setViewportSize({ width: 2100, height: 980 });
  await page.goto(origin + "/app/quotes/3", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Ajouter des produits", exact: true }).first().click();
  const separator = page.locator(".quote-workspace [data-separator]");
  const panel = page.locator(".catalogue-pane");
  const grid = panel.locator(".catalogue-grid");
  await grid.locator(".catalogue-item").first().waitFor();
  const columns = () => grid.evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").length);
  const basis = panel.locator(".pane-heading small");
  const priceMenu = panel.locator(".price-view-menu button");
  const pricing = async (label, note) => {
    await priceMenu.click();
    await page.getByRole("menuitemradio", { name: label }).click();
    await basis.filter({ hasText: note }).waitFor();
    assert.equal(await grid.locator(".shown-price-kind:visible").count(), 0, "Mention TVA répétée sur chaque carte");
  };
  await pricing(/Prix public TVAC/, "Tous les prix sont TVAC");
  await pricing(/Prix public HTVA/, "Tous les prix sont HTVA");

  for (const [width, count] of [[535, 2], [790, 3], [1040, 4], [1240, 5], [320, 1], [550, 2]]) {
    const box = await separator.boundingBox();
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + width - (await panel.boundingBox()).width, y, { steps: 6 });
    await page.mouse.up();
    const actual = (await panel.boundingBox()).width;
    assert(Math.abs(actual - width) < 4, "Largeur du catalogue " + actual + " au lieu de " + width);
    assert.equal(await columns(), count, "Colonnes à " + width + " px");
    assert(await grid.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  }
  const total = page.locator(".devis-sommaire-total");
  await total.click();
  await page.waitForURL(/#recapitulatif$/);
  await page.locator("#recapitulatif .total-hero").waitFor();
}

export async function interactions(urls) {
  const browser = await chromium.launch();
  const errors = [];
  try {
    await headingFonts(browser, urls);
    for (const mobile of [false, true]) {
      const page = await browser.newPage({
        locale: "fr-BE",
        viewport: { width: mobile ? 320 : 1440, height: 900 },
        hasTouch: mobile,
        reducedMotion: mobile ? "reduce" : "no-preference",
      });
      page.setDefaultTimeout(10000);
      page.on("pageerror", (e) => errors.push(e.message));
      await paginate(page, urls.architecte, mobile);
      await adminNavigation(page, urls.admin, mobile);
      await adminPalette(page, mobile);
      await adminLists(page, urls.admin);
      await adminForms(page, urls.admin, mobile);
      await rooms(page, urls.architecte, mobile);
      await practice(page, urls, mobile);
      await whiteboard(page, urls.architecte, mobile);
      if (!mobile) await resizeCatalogue(page, urls.architecte);
      assert.deepEqual(errors, []);
      console.log("Navigation, recherche, pagination, demandes, factures, pièces, annulation, pratique et Excalidraw · " + (mobile ? "320 px tactile" : "1440 px clavier et souris") + " · OK");
      await page.close();
    }
  } finally {
    await browser.close();
  }
}
