import assert from "node:assert/strict";
import { chromium } from "playwright";
import { fit } from "./parcours.mjs";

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

async function rooms(page, origin, reduced) {
  await page.goto(origin + "/app/quotes/8", { waitUntil: "networkidle" });
  const order = () => page.locator(".quote-lot").evaluateAll((lots) => lots.map((el) => el.id));
  const initial = await order();
  assert.equal(initial.length, 3);
  const preview = page.locator(".room-tile").first();
  const all = page.locator(".room-current");
  const image = await preview.locator("img").first().getAttribute("src");
  await preview.press("Enter");
  await page.locator(".room-tile:focus[aria-pressed=true]").waitFor();
  assert.equal(await page.locator(".quote-lot:visible").count(), 3);
  assert.equal(await page.locator(".product-view-list").getAttribute("aria-pressed"), "true");
  await page.locator(".product-view-gallery").press("Enter");
  await page.locator(".gallery-product:visible").first().waitFor();
  await page.locator(".product-view-list").press("Enter");
  const thumbnail = page.locator(".product-thumb:visible").first();
  await thumbnail.evaluate((el) => el.decode());
  assert.equal(await thumbnail.getAttribute("src"), image);
  await all.press("Enter");
  assert.equal(await page.locator(".quote-lot:visible").count(), 3);
  await preview.click();
  await page.locator(".quote-lot").first().locator(".isolate-room").click();
  assert.equal(await page.locator(".quote-lot:visible").count(), 1);
  await page.locator(".product-view-list").press("Enter");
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
    await page.keyboard.press("Control+a");
    await page.keyboard.press("Control+d");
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
      await adminLists(page, urls.admin);
      await rooms(page, urls.architecte, mobile);
      await practice(page, urls, mobile);
      await whiteboard(page, urls.architecte, mobile);
      if (!mobile) await resizeCatalogue(page, urls.architecte);
      assert.deepEqual(errors, []);
      console.log("Pagination, pièces, annulation, pratique et Excalidraw · " + (mobile ? "320 px tactile" : "1440 px clavier et souris") + " · OK");
      await page.close();
    }
  } finally {
    await browser.close();
  }
}
