import assert from "node:assert/strict";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import axeCore from "axe-core";
import { chromium } from "playwright";
import { mesure } from "./mesure.mjs";
import { fit, reveal, scenarios } from "./parcours.mjs";
import { basculerPieces } from "./pieces.mjs";

const axe = axeCore.source;
const reference = JSON.parse(readFileSync(new URL("./avant.json", import.meta.url), "utf8"));
const formats = [390, 820, 1440];
const rounds = 3;
const dir = "test-results/interface";
const units = (m) => m.mots + m.commandes;

async function audit(page) {
  await page.evaluate(axe);

  const violations = await page.evaluate(async () => {
    const { violations } = await window.axe.run(document, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
      resultTypes: ["violations"],
    });

    return violations
      .filter((v) => ["serious", "critical"].includes(v.impact))
      .map((v) => [v.id, v.nodes.slice(0, 3).map((n) => n.target)]);
  });

  assert.deepEqual(violations, [], "axe " + JSON.stringify(violations));
}

async function screen(page, url, role, width, path, scenario, round) {
  const name = `${role}-${width}-${path.slice(1).replaceAll("/", "-")}`;
  const errors = [];
  const before = reference[role][width][path];
  const checks = {};
  const record = (e) => errors.push(e.message);

  const badResponse = (r) => {
    if (r.status() >= 400 && new URL(r.url()).origin === url)
      errors.push(`HTTP ${r.status()} · ${new URL(r.url()).pathname}`);
  };

  page.on("response", badResponse);
  page.on("pageerror", record);

  const check = async (label, run) => {
    try {
      await run();
      checks[label] = true;
    } catch (e) {
      checks[label] = false;
      errors.push(label + " · " + e.message.slice(0, 450));
    }
  };

  const main = page.locator("main");
  const admin = role === "admin";
  let after, expanded;

  try {
    const address = url + (scenario.address ?? path);
    const res = await page.goto(address, { waitUntil: "load" });
    await main.waitFor();
    await page.evaluate(() => document.fonts.ready);
    await check("route", () => {
      assert.equal(res.status(), 200);
      assert.equal(page.url(), address);
      assert.equal(res.request().redirectedFrom(), null);
    });
    await check("rôle", async () => {
      assert.equal(await page.locator(".pro-app").count(), 1);
      assert.equal(await page.locator(".pro-app").getAttribute("data-espace-pro"), admin ? "admin" : "architect");
      const account = path === "/app/compte";
      assert.equal(await page.locator(".architect-nav").count(), account ? 0 : 1);
      if (!account && width === 1440) {
        const centers = await page.locator(".architect-pages > a, .architect-pages > details > summary").evaluateAll((els) =>
          els.map((el) => {
            const range = document.createRange();
            range.selectNodeContents(el.firstChild);
            const { y, height } = range.getBoundingClientRect();
            return y + height / 2;
          }));
        const samples = admin || process.env.ARCHITECT_SAMPLES === "true";
        assert.equal(centers.length, samples ? 7 : 6);
        if (!admin) assert.equal(await page.locator('.architect-pages > a[href^="/app/echantillons"]').count(), samples ? 1 : 0);
        assert(Math.max(...centers) - Math.min(...centers) <= 1, "Plus est décalé");
      }
      assert.equal(await page.locator(".pro-nav, .nav-collapse").count(), 0);
      assert.equal(await page.locator('.architect-pages > a[href="/app/admin"]').count(), admin && !account ? 1 : 0);
      if (admin && !account) {
        assert.equal(await page.locator(".architect-logo").getAttribute("href"), "/app/admin");
        assert.deepEqual(await page.locator(".architect-pages > a").evaluateAll((links) => links.map((a) => a.pathname + a.search)),
          ["/app/admin", "/app/utilisateurs", "/app/commandes", "/app/a-facturer", "/app/demandes", "/app/devis"]);
        assert.equal(await page.locator('.architect-nav form[action="/app/changer-de-vue"]').count(), 0);
        assert.equal(await page.locator('.architect-pages details a[href="/app?vue=projets"]').count(), 1);
        assert.equal(await page.locator('.architect-nav a[href^="/app/catalogue"], .architect-nav a[href="/app"]').count(), 0);
      }
      assert.equal(await page.locator(".account-return a").count(), account ? 1 : 0);
      assert.equal(await page.locator('.architect-nav form[action="/app?index"] button').count(), admin || account ? 0 : 1);
    });
    await check("contenu", async () => {
      const title = main.locator("h1");
      assert(await title.isVisible());
      const field = title.locator("textarea");
      assert.match(
        (await field.count()) ? await field.inputValue() : await title.innerText(),
        scenario.heading,
      );
      assert.equal(await main.locator("[role=alert]:visible").count(), 0);
      assert.equal(await main.locator("table, [role=table]").count(), 0);
    });
    await check("action", async () => {
      const control = main.locator(scenario.primary).first();
      await control.click({ trial: true });
      await control.focus();
      assert(await control.evaluate((el) => el === document.activeElement));
    });
    await page.evaluate(() => {
      document.activeElement.blur();
      window.scrollTo(0, 0);
    });
    await check("aperçu", async () => {
      const [selector, n] = scenario.compact;
      assert.equal(await main.locator(selector).count(), n, selector);
    });
    await check("largeur", () => fit(main));
    after = await main.evaluate(mesure);

    if (round === 1) await page.screenshot({ path: `${dir}/${name}.png`, fullPage: true });
    await check("accessibilité", () => audit(page));
    // Mesurer le devis replié à l’ouverture puis vérifier les deux états au clavier.
    if (scenario.collapse) {
      const toggle = main.locator(scenario.collapse);
      assert.equal(await main.locator(".product-row:visible").count(), 0);
      assert.equal(await main.locator(".quote-lot:visible").count(), 3);
      assert.equal(await main.locator('.room-fold[aria-expanded="false"]').count(), 3);
      await basculerPieces(toggle, true);
      assert.equal(await main.locator('.room-fold[aria-expanded="true"]').count(), 3);
      assert.equal(await main.locator(".product-row:visible").count(), 7);
      expanded = await main.evaluate(mesure);
      assert(units(expanded) <= units(before), "Liste complète plus dense que le devis de référence");
      await fit(main);
      await audit(page);
      await basculerPieces(toggle, false);
      assert.equal(await main.locator(".product-row:visible").count(), 0);
      assert.deepEqual(await main.evaluate(mesure), after, "Le repli ne restitue pas le récapitulatif initial");
      await basculerPieces(toggle, true);
      assert.deepEqual(await main.evaluate(mesure), expanded, "La liste ne retrouve pas tout son contenu");
    }
    await check("ouverture", () =>
      scenario.unfold ? scenario.unfold(main) : reveal(main, ...scenario.panel),
    );
    await check("parcours", () => scenario.task(main, admin, audit));
    checks["texte divisé par deux"] = 2 * after.mots <= before.mots;

    if (2 * units(after) > units(before)) errors.push("Plus de la moitié de la densité initiale");
  } catch (e) {
    errors.push(e.message.slice(0, 450));
  } finally {
    page.off("pageerror", record);
    page.off("response", badResponse);
  }

  const score = Object.values(checks).filter(Boolean).length;
  // Chaque écran doit réduire de moitié mots + commandes. Le dixième
  // point distingue les écrans qui ont aussi divisé le texte seul par deux.
  const passed = !errors.length && score >= 9 && !!after && 2 * units(after) <= units(before);

  if (!passed) {
    console.error(name, score, errors);
    await page.screenshot({ path: `${dir}/echec-${round}-${name}.png` }).catch(() => {});
  }

  return { path, before, after, expanded, checks, score, errors, passed };
}

export async function evaluate(urls) {
  assert.deepEqual(Object.keys(scenarios).sort(), ["admin", "architecte"]);
  assert.deepEqual(Object.keys(reference).sort(), Object.keys(scenarios).sort());
  mkdirSync(dir, { recursive: true });
  const browser = await chromium.launch();
  const report = [];

  try {
    for (let round = 1; round <= rounds; round++) {
      const views = await Promise.all(
        Object.entries(scenarios).map(async ([role, pages]) => {
          const results = [];

          for (const width of formats) {
            assert.deepEqual(Object.keys(pages).sort(), Object.keys(reference[role][width]).sort());

            const page = await browser.newPage({
              locale: "fr-BE",
              viewport: { width, height: 900 },
              reducedMotion: "reduce",
            });

            page.setDefaultTimeout(8000);
            page.setDefaultNavigationTimeout(12000);
            const screens = [];

            for (const [path, scenario] of Object.entries(pages)) {
              screens.push(await screen(page, urls[role], role, width, path, scenario, round));
            }

            await page.close();
            const before = screens.reduce((sum, s) => sum + units(s.before), 0);
            const after = screens.reduce((sum, s) => sum + (s.after ? units(s.after) : Infinity), 0);
            const min = Math.min(...screens.map((s) => s.score));
            const passed = 2 * after <= before && screens.every((s) => s.passed);
            console.log(
              `Tour ${round} · ${role} ${width}px · ${before} → ${after} · baisse ${(100 - (100 * after) / before).toFixed(1)} % · minimum ${min}/10 · ${passed ? "OK" : "ÉCHEC"}`,
            );
            results.push({ role, width, before, after, min, screens, passed });
          }

          return results;
        }),
      );

      report.push(views.flat());
      writeFileSync(`${dir}/rapport.json`, JSON.stringify(report, null, 2) + "\n");

      if (views.flat().some((v) => !v.passed))
        throw Error("Tour refusé. Corriger les écrans en échec avant de relancer.");
    }
  } finally {
    await browser.close();
  }
}
