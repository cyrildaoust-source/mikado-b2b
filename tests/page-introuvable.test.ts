import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createStaticHandler, createStaticRouter, StaticRouterProvider } from "react-router";
import { LangProvider } from "../app/i18n/react";
import { loader } from "../app/routes/app.$";
import { ErrorBoundary } from "../app/routes/app.catalogue.$id";

test("la page attrape-tout renvoie un 404 sans texte à afficher", async () => {
  try {
    await loader();
  } catch (error) {
    assert.ok(error instanceof Response);
    assert.equal(error.status, 404);
    assert.equal(await error.text(), "");
    return;
  }
  assert.fail("La route devait lever une réponse 404.");
});

async function productError(path: string, role = "architect", status = 404) {
  const handler = createStaticHandler([{
    id: "routes/app",
    path: "/app",
    loader: () => ({ user: { id: 7, role }, canQuote: role !== "admin" }),
    children: [{
      path: "catalogue/:id",
      Component: () => null,
      loader: () => { throw new Response("détail interne", { status }); },
      ErrorBoundary,
    }],
  }]);
  const context = await handler.query(new Request(`https://example.test/app/catalogue/${path}`));

  assert.ok(!(context instanceof Response));
  assert.equal(context.statusCode, status);
  const router = createStaticRouter(handler.dataRoutes, context);
  const children = createElement(StaticRouterProvider, { router, context, hydrate: false });

  return renderToStaticMarkup(createElement(LangProvider, { lang: "en", children }));
}

test("fiche introuvable ouverte directement : recherche sans JavaScript, devis et demande de prix", async () => {
  const html = await productError("12345?devis=42&variante=678");

  assert.match(html, /Product not found/);
  assert.match(html, /<form method="get" action="\/app\/catalogue" role="search">/);
  assert.match(html, /<input type="search" name="q"/);
  assert.match(html, /<input type="hidden" name="devis" value="42"/);
  assert.match(html, /<button type="submit"[^>]*>Search<\/button>/);
  assert.match(html, /href="\/app\/catalogue\?devis=42"/);
  assert.match(html, /href="\/app\/demandes\?type=prix&amp;produit=12345"/);
  assert.doesNotMatch(html, /Back to search|variante|détail interne/);
});

test("fiche indisponible : la recherche respecte le mode sans devis et la lecture seule", async () => {
  const alone = await productError("produit-absent?devis=aucun", "architect", 503);
  const admin = await productError("12345?devis=42", "admin");
  const invalid = await productError("12345?devis=invalide");

  assert.match(alone, /href="\/app\/catalogue\?devis=aucun"/);
  assert.doesNotMatch(alone, /produit-absent|détail interne/);
  assert.match(admin, /<input type="search" name="q"/);
  assert.doesNotMatch(admin, /demandes|devis/);
  assert.doesNotMatch(invalid, /invalide|devis/);
});
