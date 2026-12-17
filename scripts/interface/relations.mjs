import assert from "node:assert/strict";

// Chaque étape clique le lien affiché et vérifie la destination ET ses données.
// Les deux comptes voient les projets autorisés, même avec une URL saisie à la main.
export async function relations(page, origin, admin, fit) {
  const main = page.locator("main");

  const follow = async (control, pathname, query = {}) => {
    await control.click();
    await page.waitForURL(
      (u) =>
        u.origin === origin &&
        u.pathname === pathname &&
        Object.entries(query).every(([key, value]) => u.searchParams.get(key) === value),
    );
    await main.locator("h1").waitFor();
    await fit(main);
  };

  const expected = async () => {
    await main.locator('.project-open[href="/app/quotes/4"]').waitFor();
    assert.equal(await main.locator(".project-open").count(), 2);
    assert.match(await main.locator(".project-list").innerText(), /Maison Brugmann/);
    assert.match(await main.locator(".project-list").innerText(), /Montjoie/);
  };

  await page.goto(origin + "/app/marques");
  const card = main.locator(".brand-card").filter({ hasText: "&Tradition" }).first();
  await card.locator("h2 a").waitFor();
  assert.equal(await card.locator("h2 a").textContent(), "&Tradition");
  const scene = card.locator("h2 a img");
  assert.equal(await scene.getAttribute("src"), "/ambiances/tradition.webp");
  await scene.evaluate((image) => image.decode());
  assert.equal(await main.locator('.brand-card img:not([src^="/ambiances/"])').count(), 0);
  await follow(card.locator("h2 a"), "/app/catalogue", { marque: "&Tradition" });
  await main.locator("h1").filter({ hasText: "&Tradition" }).waitFor();
  await follow(main.locator(".related-quotes"), "/app/devis", { marque: "&Tradition" });
  await expected();

  const target = admin ? "" : "?devis=3";
  const scope = admin ? {} : { devis: "3" };
  await page.goto(origin + "/app/catalogue" + target);
  await follow(main.locator(".catalogue-item .brand-link").first(), "/app/catalogue", {
    marque: "&Tradition",
    ...scope,
  });
  await follow(
    main.locator('.catalogue-card[href^="/app/catalogue/201"]').first(),
    "/app/catalogue/201",
    scope,
  );
  await follow(main.locator('.product-relations a[href*="designer="]'), "/app/catalogue", {
    designer: "Studio fictif",
    marque: "&Tradition",
    ...scope,
  });
  await main.locator(".catalogue-card").nth(1).waitFor();
  assert.equal(await main.locator(".catalogue-card").count(), 2);
  await follow(
    main.locator('.catalogue-card[href^="/app/catalogue/201"]').first(),
    "/app/catalogue/201",
    scope,
  );
  await follow(main.locator(".catalogue-tag").filter({ hasText: "Salon" }).first(), "/app/catalogue", {
    tag: "Salon",
    ...scope,
  });
  await main.locator("h1").filter({ hasText: "Salon" }).waitFor();
  assert.equal(await main.locator(".catalogue-item").count(), 5);
  await follow(main.locator(".catalogue-card").first(), "/app/catalogue/201", scope);
  await follow(main.locator(".related-quotes"), "/app/devis", { produit: "201" });
  await expected();

  const project = main
    .locator("li")
    .filter({ has: page.locator('a.project-open[href="/app/quotes/4"]') })
    .first();

  await project.locator("[data-slot=collapsible-trigger]").click();
  await follow(project.getByRole("link", { name: "Élodie Martin" }), "/app/devis", {
    client: "Élodie Martin",
  });
  await main.locator(".project-open").nth(1).waitFor({ state: "detached" });
  assert.equal(await main.locator(".project-open").count(), 1);
  await follow(main.locator(".quote-status-link").first(), "/app/devis", { status: "ordered" });
  await main.locator('a.project-open[href="/app/quotes/5"]').waitFor();
  assert.equal(await main.locator(".project-open").count(), 2);
}
