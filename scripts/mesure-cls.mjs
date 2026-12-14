// Mesure des sauts de mise en page (CLS) côté architecte, page par page et
// interaction par interaction.
//
//   node scripts/mesure-cls.mjs [--base http://localhost:3001] [--largeurs 390,820,1440]
//                               [--sortie /tmp/cls] [--pages /app,/app/devis]
//
// Le serveur tourne en démo architecte (voir scripts/controle-visuel-complet.sh).
// Trois mesures :
//   chargement   somme des layout-shift après le premier affichage (le CLS du navigateur)
//   navigation   sauts pendant un passage d'une page à l'autre par le menu, clic compris
//                (le navigateur ne les compte pas dans le CLS parce qu'ils suivent un
//                clic, mais on les voit)
//   commandes    page descendue, chaque liste déroulante, menu et volet ouvert puis
//                refermé : sauts mesurés, défilement perdu, page allongée par un menu
//                ouvert en bas d'écran, et défilement perdu en cochant un filtre
// Code de sortie 1 si une mesure dépasse 0,01 ou si la page défile toute seule.
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith("--"))
      acc.push([
        a.slice(2),
        all[i + 1]?.startsWith("--") ? "1" : (all[i + 1] ?? "1"),
      ]);
    return acc;
  }, []),
);
const base = args.base ?? "http://localhost:3001";
const out = args.sortie ?? "/tmp/cls";
mkdirSync(out, { recursive: true });
const WIDTHS = (args.largeurs ?? "390,820,1440").split(",").map(Number);
const SEUIL = 0.01;

const PAGES = [
  "/app",
  "/app/devis",
  "/app/catalogue",
  "/app/catalogue/:fiche",
  "/app/selection",
  "/app/quotes/:devis",
  "/app/quotes/:devis/moodboard",
  "/app/quotes/:devis/carnet",
  "/app/carnets",
  "/app/marques",
  "/app/echantillons",
  "/app/commandes",
  "/app/suivi",
  "/app/pratique",
  "/app/compte",
  "/app/compte?onglet=parrainage",
  "/app/cabinet",
];

// Observateur posé avant tout script de la page.
const INIT = () => {
  window.__shifts = [];
  const name = (n) => {
    if (!n || !n.tagName) return "?";
    const c =
      typeof n.className === "string" && n.className.trim()
        ? "." + n.className.trim().split(/\s+/).slice(0, 2).join(".")
        : "";
    return n.tagName.toLowerCase() + c;
  };
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) {
      window.__shifts.push({
        t: e.startTime,
        value: e.value,
        input: e.hadRecentInput,
        sources: (e.sources || []).slice(0, 3).map((s) => ({
          node: name(s.node),
          dy: Math.round(s.currentRect.y - s.previousRect.y),
          dh: Math.round(s.currentRect.height - s.previousRect.height),
        })),
      });
    }
  }).observe({ type: "layout-shift", buffered: true });
};

const take = (page) =>
  page.evaluate(() => window.__shifts.splice(0)).catch(() => []);
const sum = (s, withInput = false) =>
  s.filter((x) => withInput || !x.input).reduce((a, x) => a + x.value, 0);
const top = (s) => {
  const by = new Map();
  for (const x of s)
    for (const src of x.sources)
      by.set(
        `${src.node} dy=${src.dy} dh=${src.dh}`,
        (by.get(`${src.node} dy=${src.dy} dh=${src.dh}`) ?? 0) + x.value,
      );
  return [...by]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([k, v]) => `${k} (${v.toFixed(3)})`);
};
const settle = async (page, ms = 900) => {
  await page
    .waitForLoadState("networkidle", { timeout: 8000 })
    .catch(() => null);
  await page.waitForTimeout(ms);
};

const browser = await chromium.launch();
let fiche = args.fiche;
let devis = args.devis;
{
  const p = await browser.newPage();
  await p
    .goto(base + "/app/catalogue", { waitUntil: "networkidle" })
    .catch(() => null);
  fiche ??= (
    await p
      .locator('a[href^="/app/catalogue/"]')
      .first()
      .getAttribute("href")
      .catch(() => null)
  )?.match(/(\d+)/)?.[1];
  await p
    .goto(base + "/app/devis", { waitUntil: "networkidle" })
    .catch(() => null);
  devis ??= (
    await p
      .locator('a[href^="/app/quotes/"]')
      .first()
      .getAttribute("href")
      .catch(() => null)
  )?.match(/(\d+)/)?.[1];
  await p.close();
}
const fill = (p) =>
  p.replace(":fiche", fiche ?? "").replace(":devis", devis ?? "");
const only = args.pages ? args.pages.split(",") : null;
const pages = PAGES.filter((p) => !only || only.includes(p)).filter(
  (p) => !(p.includes(":fiche") && !fiche) && !(p.includes(":devis") && !devis),
);

const rows = [];
const isBad = (r) =>
  r.cls > SEUIL || Math.abs(r.scroll ?? 0) > 2 || (r.grow ?? 0) > 2;
const note = (r) => {
  rows.push(r);
  console.log(
    `${isBad(r) ? "✗" : "✓"} ${String(r.w).padStart(4)} ${r.kind.padEnd(10)} ${r.what.slice(0, 70).padEnd(70)} cls=${r.cls.toFixed(4)}${r.scroll ? ` défilement=${r.scroll}px` : ""}${r.grow ? ` page allongée=${r.grow}px` : ""}${r.top.length ? "  ← " + r.top.join(", ") : ""}`,
  );
};

for (const w of WIDTHS) {
  const ctx = await browser.newContext({
    viewport: { width: w, height: w < 700 ? 780 : w < 1100 ? 1000 : 900 },
    deviceScaleFactor: 1,
    hasTouch: w < 1024,
    isMobile: w < 700,
  });
  await ctx.addInitScript(INIT);
  const page = await ctx.newPage();

  // 1. Chargement de chaque page.
  for (const raw of pages) {
    await page.goto(base + fill(raw), { waitUntil: "load" }).catch(() => null);
    await settle(page, 1500);
    const s = await take(page);
    note({
      w,
      kind: "chargement",
      what: raw,
      cls: sum(s),
      top: top(s.filter((x) => !x.input)),
    });
  }

  // 2. Navigation par le menu, sans recharger.
  await page.goto(base + "/app", { waitUntil: "load" });
  await settle(page);
  await take(page);
  const targets = [
    "/app/devis",
    "/app/catalogue",
    "/app/marques",
    "/app/carnets",
    "/app/selection",
    "/app",
    "/app/compte",
    "/app/devis",
    "/app",
  ];
  for (const to of targets) {
    const toggle = page.locator(".pro-nav-toggle");
    if (await toggle.isVisible().catch(() => false)) {
      await toggle.click();
      await page.waitForTimeout(450);
      await take(page);
    }
    const from = new URL(page.url()).pathname;
    const link = page
      .locator(`.pro-nav a[href="${to}"]:visible, a[href="${to}"]:visible`)
      .first();
    if (!(await link.count())) continue;
    await link.click().catch(() => null);
    await page.waitForURL((u) => u.pathname === to).catch(() => null);
    await settle(page);
    const s = await take(page);
    note({
      w,
      kind: "navigation",
      what: `${from} → ${to}`,
      cls: sum(s, true),
      top: top(s),
    });
  }

  // 3. Listes et menus ouverts puis refermés, page descendue.
  for (const raw of pages) {
    if (raw.includes("moodboard") || raw.includes("carnet")) continue;
    await page.goto(base + fill(raw), { waitUntil: "load" }).catch(() => null);
    await settle(page);
    const handles = await page.$$("select, details > summary, [role=combobox]");
    let n = 0;
    for (const h of handles) {
      if (n >= 8) break;
      const ok = await h
        .evaluate((e) => {
          const r = e.getBoundingClientRect();
          return (
            r.width > 0 &&
            r.height > 0 &&
            !e.closest(
              "[hidden], dialog:not([open]), details:not([open]) > :not(summary)",
            ) &&
            getComputedStyle(e).visibility !== "hidden"
          );
        })
        .catch(() => false);
      if (!ok) continue;
      // Commande placée au milieu de l'écran : la page est descendue.
      await h.evaluate((e) => {
        const r = e.getBoundingClientRect();
        window.scrollBy(0, r.top - innerHeight / 2);
      });
      await page.waitForTimeout(300);
      await take(page);
      let before = await page.evaluate(() => scrollY);
      const label = await h.evaluate((e) =>
        (
          e.getAttribute("aria-label") ||
          e.innerText ||
          e.getAttribute("name") ||
          e.className ||
          e.tagName
        )
          .trim()
          .replace(/\s+/g, " ")
          .slice(0, 40),
      );
      const tag = await h.evaluate((e) => e.tagName.toLowerCase());
      let grow = 0,
        pick = 0;
      try {
        if (tag === "select") {
          await h.click({ timeout: 2000 });
          await page.waitForTimeout(200);
          await page.keyboard.press("Escape");
          await page.waitForTimeout(300);
          const opts = await h.evaluate((e) =>
            [...e.options].filter((o) => !o.disabled).map((o) => o.value),
          );
          const cur = await h.evaluate((e) => e.value);
          const other = opts.find((v) => v !== cur);
          if (other !== undefined) {
            await h.selectOption(other);
            await settle(page, 600);
            if (await h.evaluate((e) => e.isConnected).catch(() => false)) {
              await h.selectOption(cur).catch(() => null);
              await settle(page, 600);
            }
          }
        } else {
          // Menu posé en bas de l'écran : ouvert, il ne doit pas allonger la page.
          await h.evaluate((e) =>
            window.scrollBy(
              0,
              e.getBoundingClientRect().top - innerHeight * 0.8,
            ),
          );
          await page.waitForTimeout(250);
          await take(page);
          before = await page.evaluate(() => scrollY);
          const docBefore = await page.evaluate(
            () => document.documentElement.scrollHeight,
          );
          await h.click({ timeout: 2000 });
          await page.waitForTimeout(450);
          grow =
            (await page.evaluate(() => document.documentElement.scrollHeight)) -
            docBefore;
          // Liste à cases (filtres) : une case cochée garde la page où elle est.
          const box = await h.evaluateHandle((e) =>
            e.parentElement?.matches(".brand-picker")
              ? e.parentElement.querySelector("input[type=checkbox]")
              : null,
          );
          if (box.asElement() && (await box.asElement().isVisible())) {
            const y0 = await page.evaluate(() => scrollY);
            await box
              .asElement()
              .check({ timeout: 2000 })
              .catch(() => null);
            await settle(page, 600);
            pick = Math.round((await page.evaluate(() => scrollY)) - y0);
            await page.goBack().catch(() => null);
            await settle(page, 400);
          } else {
            const open = await h
              .evaluate((e) => e.parentElement?.open ?? true)
              .catch(() => false);
            if (open)
              await h
                .click({ timeout: 2000 })
                .catch(() => page.keyboard.press("Escape"));
            await page.waitForTimeout(450);
          }
        }
      } catch {
        await page.keyboard.press("Escape").catch(() => null);
        continue;
      }
      const after = await page.evaluate(() => scrollY);
      const s = await take(page);
      note({
        w,
        kind: "commande",
        what: `${raw} · ${tag} « ${label} »`,
        cls: sum(s, true),
        scroll: pick || (grow ? 0 : Math.round(after - before)),
        grow,
        top: top(s),
      });
      n++;
      if (
        new URL(page.url()).pathname + new URL(page.url()).search !==
        fill(raw)
      ) {
        await page
          .goto(base + fill(raw), { waitUntil: "load" })
          .catch(() => null);
        await settle(page);
      }
    }
  }
  await ctx.close();
}
await browser.close();
writeFileSync(`${out}/cls.json`, JSON.stringify(rows, null, 2));
const bad = rows.filter(isBad);
const total = (k) =>
  rows.filter((r) => r.kind === k).reduce((a, r) => a + r.cls, 0);
console.log(
  `\n${rows.length} mesures, ${bad.length} sauts. Somme chargement ${total("chargement").toFixed(3)}, navigation ${total("navigation").toFixed(3)}, commandes ${total("commande").toFixed(3)}.`,
);
process.exit(bad.length ? 1 : 0);
