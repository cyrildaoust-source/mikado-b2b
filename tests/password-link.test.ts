import test from "node:test";
import assert from "node:assert/strict";
import { chromium, type Page } from "playwright";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createStaticHandler, createStaticRouter, StaticRouterProvider } from "react-router";
import * as invitation from "../app/routes/invitation.$token";
import * as reset from "../app/routes/nouveau-mot-de-passe.$token";
import { assertSameOrigin } from "../app/services/auth.server";

const site = "https://pro.example";

test("les POST sans origine, opaques, invalides ou étrangers restent refusés en 403", () => {
  for (const origin of [undefined, "null", "mal formé", "https://autre.example", site + ":8443"]) {
    const request = new Request(site, { method: "POST", headers: origin ? { origin } : {} });
    assert.throws(() => assertSameOrigin(request), (e) => e instanceof Response && e.status === 403);
  }
});

test("invitation et récupération sans JavaScript envoient la bonne origine sans divulguer le jeton", async (t) => {
  const browser = await chromium.launch().catch((error) => {
    if (!process.env.CI && /Executable doesn't exist/.test(error.message)) return null;
    throw error;
  });
  if (!browser) return t.skip("pas de navigateur Playwright sur cette machine");
  t.after(() => browser.close());

  for (const [path, route] of [["invitation", invitation], ["nouveau-mot-de-passe", reset]] as const) {
    const url = site + "/" + path + "/jeton-fictif";
    const { query, dataRoutes } = createStaticHandler([{
      path: "/" + path + "/:token",
      Component: route.default,
      loader: () => ({ valid: true, email: "test@example.com", name: "Test" }),
    }]);
    const context = await query(new Request(url));
    assert.ok(!(context instanceof Response));
    const router = createStaticRouter(dataRoutes, context);
    const body = renderToStaticMarkup(createElement(StaticRouterProvider, { router, context, hydrate: false }));
    const page: Page = await browser.newPage({ javaScriptEnabled: false });
    // Interception intégrale : pas de réseau, ni compte ou message réels.
    await page.route("**/*", (r) => r.fulfill({ contentType: "text/html", headers: route.headers(), body }));
    await page.goto(url);
    await page.locator('input[name="password"]').fill("exemple-fictif");
    const [post] = await Promise.all([
      page.waitForRequest((r) => r.method() === "POST"),
      page.locator('form:has(input[name="password"]) button:not([type="button"])').click(),
    ]);
    assert.equal(post.url(), url);
    const headers = await post.allHeaders();
    assert.equal(headers.origin, site);
    assert.equal(headers.referer, site + "/");
    assertSameOrigin(new Request(url, { method: "POST", headers }));
    await page.close();
  }
});
