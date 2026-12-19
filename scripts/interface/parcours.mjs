import { filtrerPieces } from "../filtre-pieces.mjs";
import { ouvrirGalerie } from "./pieces.mjs";
import { relations } from "./relations.mjs";
import assert from "node:assert/strict";
import { devices } from "playwright";

const verify = async (target, pattern) => {
  await target.waitFor({ state: "visible" });

  if (pattern) assert.match(await target.innerText(), pattern);
};

// Un vrai appui au clavier, puis contrôle du contenu rendu et de la fermeture.
export async function reveal(main, selector, content, pattern) {
  const panel = main.locator(selector).first();
  const summary = panel.locator(":scope > [data-slot=collapsible-trigger]");
  const detail = panel.locator(content).first();
  await verify(summary);
  assert.equal(await detail.isVisible(), false, selector + " déjà ouvert");
  await summary.scrollIntoViewIfNeeded();
  await summary.press("Enter");
  await verify(detail, pattern);
  await fit(main);
  await summary.press("Space");
  await detail.waitFor({ state: "hidden" });
  assert(await summary.evaluate((el) => el === document.activeElement), "Focus perdu");
}

export async function fit(main) {
  const issues = await main.evaluate((root) => {
    const width = document.documentElement.clientWidth;
    const out = [];

    if (document.documentElement.scrollWidth > width + 1) out.push("page");

    for (const el of root.querySelectorAll("button, a[href], input, select, summary, textarea")) {
      if (!el.checkVisibility({ visibilityProperty: true }) || el.closest(".visually-hidden, [hidden]"))
        continue;
      const r = el.getBoundingClientRect();

      if (r.width > 2 && (r.left < -1 || r.right > width + 1)) out.push(el.outerHTML.slice(0, 100));
    }

    return out;
  });

  assert.deepEqual(issues, [], "Commandes hors écran " + issues.slice(0, 2).join(", "));
}

async function photos(main) {
  const preview = main.locator(".project-preview").first();
  await verify(preview);
  await preview.scrollIntoViewIfNeeded();
  await preview
    .locator("img")
    .first()
    .evaluate(async (img) => {
      await img.decode();

      if (!img.naturalWidth || img.getBoundingClientRect().width < 20) throw Error("Image absente");
    });
}

async function more(main, selector, count) {
  await main.getByText("Voir plus", { exact: true }).first().press("Enter");
  await verify(main.locator(selector).nth(count - 1));
  assert.equal(await main.locator(selector).count(), count);
  await fit(main);
}

const shared = {
  "/app": {
    heading: /Accueil/,
    primary: ".portfolio-actions a[href*='relance']",
    compact: [".dash-task", 3],
    panel: ["#dash-orders", ".delivery-list", /Maison Brugmann/],
    async task(main, admin) {
      await photos(main);
      await verify(
        main.locator(".portfolio-value"),
        admin ? /12[\s\S]*128\s*295,59/ : /9[\s\S]*113\s*611,05/,
      );
      assert.equal(await main.locator(".portfolio-stages a").count(), 3);
      await verify(main.locator(".dash-task").first(), /Bureau Louise[\s\S]*Relancer/);
      await more(main, ".dash-task", 8);
      await main.getByRole("button", { name: "Réduire", exact: true }).click();
      assert.equal(await main.locator(".dash-task").count(), 3);

      if (admin) await verify(main.locator('a[href="/app/admin"]'));
      else await reveal(main, "#activite", ".feed-row", /Studio Louise/);
      await main.locator(".portfolio-value").click();
      await main.page().waitForURL("**/app/devis?status=ongoing");
      await verify(main.locator(".project-open").nth(admin ? 11 : 8));
      assert.equal(await main.locator(".project-open").count(), admin ? 12 : 9);
    },
  },
  "/app/devis": {
    heading: /devis/i,
    primary: 'input[name="q"]',
    compact: [".project-open", 5],
    panel: [".project-list .disclosure", "dl", /Dernière activité/],
    async task(main, admin) {
      await photos(main);
      await verify(main.locator(".project-price").first(), /€.*HTVA/);
      assert.equal(await main.locator("select[name=archi]").count(), admin ? 1 : 0);
      await more(main, ".project-open", admin ? 14 : 11);
      assert.equal(
        await main.locator(".project-open").getByText("Villa du Lac", { exact: true }).count(),
        admin ? 1 : 0,
      );
      await main.locator("input[name=q]").fill("Brugmann");
      await main.page().waitForURL((u) => u.searchParams.get("q") === "Brugmann");
      await main.locator(".project-open").nth(1).waitFor({ state: "detached" });
      await verify(main.locator(".project-list dl"), /Élodie Martin/);
      assert.equal(await main.locator(".project-open").count(), 1);
      await main.locator(".project-open").click();
      await main.page().waitForURL("**/app/quotes/4");
      const title = main.locator("h1 textarea");
      await verify(title);
      assert.equal(await title.inputValue(), "Maison Brugmann");
      const page = main.page();
      await relations(page, new URL(page.url()).origin, admin, fit);
    },
  },
  "/app/quotes/3": {
    heading: /Montjoie/,
    primary: ".row-menu button[aria-label=Projet]",
    compact: [".room-tile", 3],
    collapse: ".rooms-fold",
    panel: [".quote-summary .disclosure", ".sumrow", /Produits retenus/],
    async task(main) {
      await photos(main);
      const total = main.locator(".total-gross");
      await verify(total, /TVAC[\s\S]*29\s*197,36/);
      const before = await total.innerText();
      assert.equal(await main.locator(".product-view-list").count(), 0);
      assert.equal(await main.locator(".product-row:visible").count(), 7);
      const rooms = main.locator(".quote-lot");
      for (const [i, n] of [3, 2, 2].entries()) {
        const room = rooms.nth(i);
        const tile = main.locator(".room-tile").nth(i);
        assert.equal(await tile.locator("img").count(), 1);
        await tile.press("Enter");
        assert.equal(await tile.getAttribute("aria-pressed"), "true");
        await verify(room);
        assert.equal(await main.locator(".quote-lot:visible").count(), 3);
        assert.equal(await room.locator(".product-row:visible").count(), n);
        assert.equal(await room.locator(".lot-footer button").count(), 1);
        const fold = room.locator(".room-fold");
        await verify(fold, /Replier/);
        if (i === 0) {
          const gap = await room.evaluate(async (el) => {
            // Laisser focusRoom terminer son défilement avant de simuler celui de l’utilisateur.
            await new Promise(requestAnimationFrame);
            el.scrollIntoView({ block: "start", behavior: "instant" });
            const pane = el.closest(".quote-pane");
            const scroller = pane && getComputedStyle(pane).overflowY === "auto" ? pane : window;
            scroller.scrollBy({ top: 120, behavior: "instant" });
            await new Promise(requestAnimationFrame);
            const summary = document.querySelector(".devis-sommaire").getBoundingClientRect();
            const header = el.querySelector(".lot-heading").getBoundingClientRect();

            return header.top - summary.bottom;
          });
          assert(Math.abs(gap) <= 1, "La pièce doit rester sous le sommaire pendant le défilement");
        }
        await fold.press("Space");
        assert.equal(await room.locator(".product-row:visible").count(), 0);
        await verify(room.locator(".room-fold:focus"), /Déplier/);
        await verify(main.getByRole("button", { name: "Tout déplier", exact: true }));
        await fold.press("Space");
        await verify(main.getByRole("button", { name: "Tout replier", exact: true }));
        await ouvrirGalerie(main.page());
        assert.equal(await main.locator(".quote-lot:visible").count(), 3);
        assert.equal(await room.locator(".gallery-product:visible").count(), n);
        await filtrerPieces(main.page(), i);
        assert.equal(await main.locator(".quote-lot:visible").count(), 1);
        await room.locator(".gallery-product").first().press("Enter");
        await verify(room.locator(".product-row").first().locator('input[type="number"]').first());
        await room.locator(".drag-row:focus").waitFor();
        await fit(main);
        await filtrerPieces(main.page());
      }

      assert.equal(await total.innerText(), before);
      await reveal(main, ".quote-summary .disclosure:last-child", ".payment-summary", /Acompte/);
    },
  },
  "/app/compte": {
    heading: /Mon compte/,
    primary: ".account-block button",
    compact: [".account-legal-links:visible", 0],
    panel: ["#account-legal", ".account-legal-links", /Mentions légales/],
    async task(main, admin) {
      if (!admin) await reveal(main, "#account-language", "select[name=lang]");
      assert.equal(await main.locator(".account-margin").count(), admin ? 0 : 1);

      if (!admin) await reveal(main, ".account-margin", "input[name=marginAlert]");
      await main.getByRole("button", { name: "Changer le mot de passe" }).click();
      await verify(main.locator("input[name=current]"));
      await main.getByRole("button", { name: "Annuler" }).click();
    },
  },
};

export const scenarios = {
  architecte: {
    ...shared,
    "/app/parrainage": {
      heading: /Parrainage/,
      primary: ".ref-link button",
      compact: [".ref-sim:visible", 0],
      panel: ["#ref-how", ".ref-steps", /Partagez votre lien/],
      async task(main) {
        await main.locator("#ref-commission [data-slot=collapsible-trigger]").press("Enter");
        const amount = main.locator(".ref-sim-amount");
        const before = await amount.innerText();
        await main.locator(".ref-sim-range input").press("ArrowRight");
        assert.notEqual(await amount.innerText(), before);
      },
    },
    "/app/catalogue": {
      heading: /Catalogue/,
      primary: ".catalogue-filters input[type=search]",
      compact: [".catalogue-item", 8],
      async unfold(main) {
        await more(main, ".catalogue-item", 34);
        const item = main.locator(".catalogue-item").last();
        await verify(item, /Luce Cilindrica/);
        await item.locator('a[href^="/app/catalogue/"]').first().click();
        await main.page().waitForURL((u) => u.pathname === "/app/catalogue/234");
        await verify(main.locator(".product-photo-open").first());
        await main.page().waitForFunction(() => !document.activeViewTransition);
        await main.page().goBack();
        await verify(item, /Luce Cilindrica/);
      },
      async task(main) {
        await verify(main.locator(".catalogue-add-form .catalogue-add").first());
        const trigger = main.locator(".price-view-menu button").first();
        const page = main.page();
        await trigger.press("Enter");
        await verify(page.getByRole("menuitemradio", { checked: true }));
        await page.keyboard.press("Escape");
        await page.getByRole("menu").waitFor({ state: "hidden" });
        await verify(main.locator(".price-view-menu button:focus"));
      },
    },
  },
  admin: {
    ...shared,
    "/app": { ...shared["/app"], address: "/app?vue=projets", heading: /Synthèse des projets/ },
    "/app/parrainage": {
      heading: /Parrainage/,
      primary: "#ref-make-title [data-slot=collapsible-trigger]",
      compact: [".ref-link-form-body:visible", 0],
      panel: ["#ref-make-title", "form", /Établir les relevés/],
      async task(main) {
        await reveal(main, "#ref-link-title", ".ref-link-form-body", /Enregistrer le parrain/);
      },
    },
    "/app/admin": {
      heading: /Administration/,
      primary: 'a[href="/app/a-facturer"]',
      compact: [".recent-project", 0],
      panel: ["#admin-recent", ".recent-project", /./],
      async task(main) {
        assert.deepEqual(
          await main.locator(".operation-stages a").evaluateAll((links) => links.map((a) => a.pathname + a.search)),
          ["a-commander", "en-route", "a-livrer", "livres"].map((stage) => `/app/commandes?vue=${stage}`),
        );
        await main.locator("#supplier-orders > [data-slot=collapsible-trigger]").press("Enter");
        await verify(main.locator("#supplier-orders .dash-late"), /transfert/);
        await reveal(main, "#supplier-receive", ".purchase-stream", /Muuto/);
        const recent = main.locator("#admin-recent");
        await recent.locator(":scope > [data-slot=collapsible-trigger]").press("Enter");
        await photos(recent);
        assert.equal(await recent.locator(".recent-project").count(), 3);
        await reveal(recent, ".dash-task .disclosure", "small", /Temps estimé/);
        await more(recent, ".recent-project", 5);

        // L’adresse sans paramètre mène directement au bureau d’administration.
        const page = main.page();
        const origin = new URL(page.url()).origin;
        const response = await page.goto(origin + "/app");
        assert.equal(response.status(), 200);
        assert.equal(page.url(), origin + "/app/admin");
        const from = response.request().redirectedFrom();
        assert.equal(from?.url(), origin + "/app");
        assert.equal(from.redirectedFrom(), null);
        await verify(main.locator("h1"), /Administration/);
        assert.equal(await main.locator(".daily-indicator").count(), 0);
        await reveal(main, "#admin-daily", ".daily-indicator", /Facturé sur/);

        const tasks = main.locator(".admin-tasks");
        await verify(tasks.locator('a[href^="/app/commandes?projet="]').first(), /Commander/);
        const reply = tasks.locator('a[href^="/app/demandes#"]');
        await verify(reply, /Répondre/);
        const target = await reply.getAttribute("href");
        await reply.press("Enter");
        await page.waitForURL((u) => u.pathname + u.hash === target);
        await verify(main.locator(target.slice(target.indexOf("#"))));
        await page.locator(".architect-logo").click();
        await page.waitForURL("**/app/admin");
        await verify(main.locator("#daily-tasks"));

        const deliver = main.locator('.operation-stages a[href$="vue=a-livrer"]');
        await verify(deliver, /À livrer/);
        await deliver.click();
        await verify(main.locator(".orders-tabs [aria-current=page]"), /À livrer/);
      },
    },
    "/app/activite": {
      heading: /Activité/,
      primary: ".activity-people a",
      compact: [".activity-people > li", 4],
      panel: ["#act-funnel", "ol", /./],
      async task(main) {
        await reveal(main, "#act-journal", ".journal", /./);
        await reveal(main, "#act-models", ".dash-stats", /Ouvertures pCon/);
        await reveal(main, "#act-losses", "p", /motif/);
        await more(main, ".activity-people > li", 7);
      },
    },
    "/app/utilisateurs": {
      heading: /Accès/,
      primary: ".access-create [data-slot=collapsible-trigger]",
      compact: [".access-people > li", 4],
      panel: [".access-create", "form", /Prénom/],
      async task(main, _admin, audit) {
        const page = main.page();
        const first = main.locator(".access-people > li").first();
        const [mark, name, email] = await Promise.all(
          [".person-mark", ".user-name", "small"].map((selector) => first.locator(selector).first().boundingBox()),
        );
        assert(mark.x + mark.width < name.x && Math.abs(name.x - email.x) <= 1, "Identité et e-mail mal alignés");
        assert(email.y > name.y + name.height, "Nom et e-mail trop proches");

        const add = main.getByRole("button", { name: "Ajouter une personne" });
        await add.press("Enter");
        const form = main.locator(".user-form");
        await verify(form.locator(".champ-aide").first());
        const fields = form.locator("input, select");
        const aligned = async () => {
          const boxes = await fields.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()));
          const columns = page.viewportSize().width === 1440 ? 4 : page.viewportSize().width === 820 ? 2 : 1;
          assert.equal(boxes.length, 4);
          for (const [i, box] of boxes.entries()) {
            const start = boxes[i - i % columns];
            assert(Math.abs(box.y - start.y) <= 1, "Champs d’invitation décalés");
            assert(Math.abs(box.x - boxes[i % columns].x) <= 1, "Colonnes d’invitation décalées");
            if (i >= columns) assert(box.y > boxes[i - columns].bottom, "Champs superposés");
          }
        };
        await aligned();
        const address = form.locator('input[type="email"]');
        await address.fill("invalide");
        await address.press("Tab");
        await verify(form.locator(".champ-erreur").first());
        await aligned();
        await form.locator("select").selectOption("house");
        await verify(form.locator(".champ-aide").last(), /contresigne/);
        await fit(main);
        await main.getByRole("button", { name: "Fermer le formulaire" }).press("Enter");

        const search = main.getByRole("searchbox");
        await search.fill("zoe");
        await search.press("Enter");
        await page.waitForURL((u) => u.searchParams.get("q") === "zoe");
        await verify(main.locator(".user-name").filter({ hasText: "Zoé Leroy" }));
        assert.equal(await main.locator(".user-name").count(), 1);
        assert(await search.evaluate((el) => document.activeElement === el));
        await main.getByRole("link", { name: "Réinitialiser" }).click();
        await verify(main.locator(".user-name").nth(3));
        const row = main.locator(".row-menu").first();
        await row.locator("button").press("Enter");
        await verify(page.getByRole("menuitem", { name: "Fiche bureau" }));
        await verify(page.getByRole("menuitem", { name: /Pratique/ }));
        await audit(page);
        await page.keyboard.press("Escape");
        await page.getByRole("menu").waitFor({ state: "hidden" });

        if (page.viewportSize().width === 390) {
          const phone = await page.context().browser().newPage({
            ...devices["iPhone SE"], viewport: { width: 320, height: 568 }, locale: "fr-BE",
            reducedMotion: "reduce",
          });

          try {
            phone.setDefaultTimeout(8000);
            await phone.goto(page.url());
            const menu = phone.locator(".access-people .row-menu").first();
            await menu.locator("button").tap();
            await verify(phone.getByRole("menuitem", { name: "Fiche bureau" }));
            await fit(phone.locator("main"));
            await audit(phone);
            await phone.getByRole("menuitem", { name: "Fiche bureau" }).tap();
            await phone.waitForURL((u) => u.pathname === "/app/cabinet" && u.searchParams.has("compte"));
            await verify(phone.locator("main h1").filter({ hasText: "Bureau de Salomé André" }));
          } finally {
            await phone.close();
          }
        }

        await more(main, ".access-people > li", 8);
        await main.locator(".user-name a").first().click();
        await verify(main.locator('a[href*="/app/devis?archi="]'));
        await verify(main.locator('a[href*="/app/cabinet?compte="]'));
      },
    },
    "/app/commandes": {
      heading: /Commandes/,
      primary: ".orders-tabs a[aria-current=page]",
      compact: [".order-overview .orders-controls:visible", 0],
      panel: [".order-overview .disclosure", ".orders-lines", /AND-EV8/],
      async task(main) {
        await main.locator(".order-overview [data-slot=collapsible-trigger]").first().click();
        await verify(main.locator(".orders-controls:visible button").first(), /Commandé/);
        await main.locator(".orders-tabs a[href*='en-route']").click();
        await verify(main.locator(".orders-empty"), /en route/);
      },
    },
  },
};
