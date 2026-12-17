import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  createStaticHandler,
  createStaticRouter,
  StaticRouterProvider,
} from "react-router";
import { load } from "cheerio";
import Administration from "../app/routes/app.admin";
import { voirPlus } from "../app/lib/voir-plus";
import { groupAdminTodos, type AdminTodo, type Kpi } from "../app/services/admin-home.server";

async function home(open: boolean, partial = false) {
  const request = new Request("http://x/app/admin" + (open ? "?jours=7" : ""));

  const kpi = (value: number, previous: number): Kpi => ({
    value,
    previous,
    days: 7,
    trend: [previous, value],
  });

  const items: AdminTodo[] = partial
    ? []
    : [
        {
          key: "late-8",
          kind: "late",
          group: "Bureau",
          title: "Maison",
          href: "/app/quotes/8",
          at: "2026-12-01",
        },
      ];

  const rows = groupAdminTodos(items);
  const data = {
    showStats: open,
    counts: { "a-commander": 3, "en-route": 1, "a-livrer": 2, livres: 7 },
    recent: [],
    issues: [],
    daily: {
      kpis: {
        invoiced: kpi(10000, 3000),
        toInvoice: kpi(20000, 0),
        lateSignatures: kpi(1, 2),
        unanswered: kpi(3, 0),
      },
      supplier: { state: "error" },
      totalActions: items.length,
      todos: voirPlus(request.url, "actions").cut(rows, rows.length),
      today: "lundi 14 décembre",
      partial,
    },
  };

  const handler = createStaticHandler([
    { path: "/app/admin", Component: Administration, loader: () => data },
  ]);

  const context = await handler.query(request);
  assert.ok(!(context instanceof Response));
  const router = createStaticRouter(handler.dataRoutes, context);

  return load(
    renderToStaticMarkup(
      createElement(StaticRouterProvider, { context, router, hydrate: false }),
    ),
  );
}

test("administration : les priorités sont visibles panneau fermé et les unités des commandes sont explicites", async () => {
  const $ = await home(false);
  const summary = $("#admin-daily button").first();
  assert.equal(summary.attr("aria-expanded"), "false");
  assert.match(summary.text(), /Indicateurs financiers/);
  assert.equal($('header a[href="/app/statistiques"]').text(), "Statistiques");
  assert.equal($("#daily-tasks").text(), "1 action à traiter");
  assert.match($('a[href="/app/quotes/8"]').text(), /Relancer[\s\S]*Maison/);
  assert.match($('a[href="/app/a-facturer#accepted"]').text(), /1 signature en retard/);
  assert.match($('header a[href="/app/a-facturer"]').text(), /HTVA.*200,00\s€/);
  assert.equal($("#supplier-orders button").first().attr("aria-expanded"), "false");
  assert.equal($("#admin-recent button").first().attr("aria-expanded"), "false");
  assert.match(
    $('a[href="/app/commandes?vue=a-commander"]').text(),
    /3Commandes par marque/,
  );
  assert.match($('a[href="/app/commandes?vue=a-livrer"]').text(), /2Projets/);
});

test("administration : les comparaisons distinguent le cumul facturé des dossiers à date", async () => {
  const $ = await home(true);
  const invoiced = $('a[href="/app/a-facturer?facture=7"]');
  assert.match(invoiced.text(), /Période précédente · 30,00\s€/);
  assert.match(
    $('#admin-daily a[href="/app/a-facturer#accepted"]').text(),
    /Il y a 7 jours · 2/,
  );
  assert.equal(
    $("#admin-daily .sr-only").text().includes("Période précédente"),
    false,
  );
  assert.match($('a[href="/app/quotes/8"]').text(), /Relancer/);
});

test("administration : une liste partielle n’annonce pas que tout est traité", async () => {
  const $ = await home(false, true);
  assert.match($("main").text(), /Données partielles/);
  assert.doesNotMatch(
    $("main").text(),
    /Aucune action en attente|0 actions à traiter/,
  );
});

test("administration : une ligne par devis, chaque action et son lien sont conservés", () => {
  const common = { title: "Maison", group: "Martin", at: "2026-12-17" };
  const todos: AdminTodo[] = [
    { ...common, key: "invoice-4", projectId: 4, kind: "invoice", href: "/app/a-facturer?projet=4" },
    { ...common, key: "order-5", projectId: 5, kind: "order", href: "/app/commandes?projet=5" },
    { ...common, key: "order-4", projectId: 4, kind: "order", href: "/app/commandes?projet=4" },
    { ...common, key: "issue-4", kind: "issue", href: "/app/quotes/4#issues-panel-title" },
  ];
  const rows = groupAdminTodos(todos);
  assert.deepEqual(rows.map((row) => row.actions.map((a) => a.href)), [
    ["/app/a-facturer?projet=4", "/app/commandes?projet=4"],
    ["/app/commandes?projet=5"],
    ["/app/quotes/4#issues-panel-title"],
  ]);
});
