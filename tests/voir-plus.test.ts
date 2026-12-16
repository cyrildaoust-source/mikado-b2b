import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createStaticHandler, createStaticRouter, StaticRouterProvider } from "react-router";
import { VoirPlus } from "../app/components/VoirPlus";
import {
  MAX_PAGES,
  PAR_PAGE,
  nextSearch,
  voirPlus,
} from "../app/lib/voir-plus";

const rows = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

test("voir plus : première tranche, une ligne de plus demandée pour savoir s'il en reste", () => {
  const p = voirPlus("http://x/app/activite", "journal");
  assert.equal(p.pages, 1);
  assert.equal(p.take, PAR_PAGE + 1);
  const t = p.cut(rows(PAR_PAGE + 1));
  assert.equal(t.items.length, PAR_PAGE);
  assert.equal(t.more, true);
  assert.equal(p.cut(rows(PAR_PAGE)).more, false);
});

test("voir plus : les tranches s'ajoutent, depuis le début", () => {
  const p = voirPlus("http://x/app/activite?journal=3&q=a", "journal", 10);
  assert.equal(p.limit, 30);
  const t = p.cut(rows(200), 200);
  assert.deepEqual(t.items, rows(30));
  assert.equal(t.total, 200);
  assert.equal(t.more, true);
});

test("voir plus : chaque liste a son paramètre", () => {
  const url = "http://x/app/activite/3?devis=2&visites=4";
  assert.equal(voirPlus(url, "devis").pages, 2);
  assert.equal(voirPlus(url, "visites").pages, 4);
  assert.equal(voirPlus(url, "journal").pages, 1);
});

test("voir plus : une adresse trafiquée reste bornée", () => {
  for (const v of ["0", "-3", "abc", "2.7e1000", ""])
    assert.equal(voirPlus(`http://x/?n=${v}`, "n").pages, 1, v);
  assert.equal(voirPlus("http://x/?n=99999999", "n").pages, MAX_PAGES);
  assert.equal(voirPlus("http://x/?n=2.9", "n").pages, 2);
});

test("voir plus : une ligne visée par un lien agrandit la coupe jusqu'à sa tranche", () => {
  const p = voirPlus("http://x/app/a-facturer", "payes", 10);
  const t = p.cut(rows(100), 100, (r) => r === 37);
  assert.equal(t.pages, 4);
  assert.equal(t.items.length, 40);
  assert.equal(p.cut(rows(100), 100, (r) => r === 3).pages, 1);
  assert.equal(p.cut(rows(100), 100, (r) => r === 999).pages, 1);
});

test("voir plus : l'adresse suivante garde les autres paramètres", () => {
  assert.equal(
    nextSearch("?q=villa&status=sent&page=2", "page", 2),
    "?q=villa&status=sent&page=3",
  );
  assert.equal(nextSearch("", "journal", 1), "?journal=2");
});

test("voir plus : un lien garde le filtre et annonce le nombre de résultats", async () => {
  const request = new Request("http://x/app/projets?q=loft");
  const page = voirPlus(request.url, "page", 2).cut(rows(3), 3);
  const routes = [{ path: "/app/projets", element: createElement(VoirPlus, { page }) }];
  const handler = createStaticHandler(routes);
  const context = await handler.query(request);
  assert.ok(!(context instanceof Response));
  const router = createStaticRouter(handler.dataRoutes, context);
  const html = renderToStaticMarkup(createElement(StaticRouterProvider, { context, router, hydrate: false }));
  assert.match(html, /<a [^>]*href="\/app\/projets\?q=loft&amp;page=2"[^>]*>Voir plus<\/a>/);
  assert.doesNotMatch(html, /<button/);
  assert.match(html, /role="status">2 sur 3</);
});
