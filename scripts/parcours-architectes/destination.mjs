import assert from "node:assert/strict";
import { ouvrir } from "./ouvrir.mjs";

export default async function destination(browser, base) {
  const page = await ouvrir(browser, base, "/app/catalogue");
  const nav = page.locator(".architect-pages");
  const quote = page.locator('.catalogue-add-form input[name="quote"]').first();
  const check = async (id) => {
    await page.locator(`.catalogue-add-form input[name="quote"][value="${id}"]`).first().waitFor({ state: "attached" });
    assert.equal(await quote.inputValue(), id);
    assert.equal(await nav.getByRole("link", { name: "Catalogue", exact: true }).getAttribute("href"), "/app/catalogue?devis=" + id);
  };

  try {
    assert.equal(await quote.inputValue(), "aucun");
    assert.equal(await page.locator(".dock-open").count(), 0);
    assert.equal(await nav.getByRole("link", { name: "Catalogue", exact: true }).getAttribute("href"), "/app/catalogue");
    await page.goto(base + "/app/catalogue?devis=3", { waitUntil: "networkidle" });
    await check("3");
    await nav.locator('a[href="/app/devis"]').click();
    await page.locator('.project-open[href="/app/quotes/2"]').click();
    await page.locator(".room-tile").first().waitFor();
    await page.goBack();
    await page.locator(".project-open").first().waitFor();
    await page.goBack();
    await check("3");

    await page.goto(base + "/app/quotes/2", { waitUntil: "networkidle" });
    const room = page.locator(".room-tile").first();
    await room.click();
    const id = (await room.getAttribute("aria-controls")).slice(4);
    assert.equal(await nav.getByRole("link", { name: "Échantillons" }).count(), 0);
    await nav.getByRole("link", { name: "Catalogue", exact: true }).click();
    await check("2");
    await page.locator(`.catalogue-add-form input[name="placement"][value="section:${id}"]`).first().waitFor({ state: "attached" });
    await nav.getByRole("link", { name: "Marques" }).click();
    await page.locator(".brand-card h2 a").first().click();
    await check("2");

    await page.goto(base + "/app/catalogue/201?devis=2", { waitUntil: "networkidle" });
    assert.equal(await page.locator(".product-sample").count(), 0);
    for (const path of ["/app/echantillons", "/app/echantillons/magasin", "/app/selection"]) {
      const r = await page.request.get(base + path, { maxRedirects: 0 });
      assert([302, 303, 307].includes(r.status()), path + " " + r.status());
    }
    for (const path of ["/app/echantillons/produits", "/app/echantillons/panier", "/app/echantillons/vignette", "/essai-client", "/app/statistiques"]) {
      assert.equal((await page.request.get(base + path)).status(), 403, path);
    }
    for (const path of ["/app/echantillons", "/app/echantillons/panier", "/essai-client"]) {
      assert.equal((await page.request.post(base + path, { headers: { Origin: base }, form: { intent: "send" } })).status(), 403, path);
    }
    await page.locator(".related-quotes").first().click();
    await page.locator('main a[href^="/app/catalogue/201"]').first().click();
    await page.waitForURL((u) => u.pathname === "/app/catalogue/201" && u.searchParams.get("devis") === "2");

    for (const target of ["aucun", "999876", "invalid"]) {
      await page.goto(base + "/app/catalogue?devis=" + target, { waitUntil: "networkidle" });
      assert.equal(await quote.inputValue(), "aucun");
      assert.equal(await page.locator(".dock-open").count(), 0);
      await page.locator(".catalogue-card:not(.is-group)").first().click();
      await page.locator(".product-add summary").click();
      await page.locator('[data-field="quote"]').waitFor();
      assert.equal(await page.locator('.product-add input[name="quote"]').inputValue(), "");
      assert.ok(await page.locator(".product-add-row > button").isDisabled());
    }
  } finally {
    await page.close();
  }

  const mobile = await ouvrir(browser, base, "/app/catalogue?devis=2", { width: 320, height: 740 });
  try {
    await mobile.emulateMedia({ reducedMotion: "reduce" });
    const photo = mobile.locator(".catalogue-card .catalogue-photo").first();
    await photo.evaluate((el) => el.addEventListener("click", () => { el.dataset.activated = "yes"; }));
    for (const menu of [".dock-pick-quote", ".dock-pick-room"]) {
      await mobile.locator(menu + " > button").tap();
      const choices = mobile.getByRole("menu");
      await choices.waitFor();
      const rect = await photo.boundingBox();
      const x = rect.x + rect.width / 3;
      const y = Math.min(720, rect.y + rect.height * 0.7);
      assert.ok(y > rect.y);
      assert.ok(await choices.evaluate((el, y) => el.getBoundingClientRect().bottom < y, y));
      await mobile.touchscreen.tap(x, y);
      await choices.waitFor({ state: "hidden" });
      assert.equal(await photo.getAttribute("data-activated"), null);
      assert.equal(mobile.url(), base + "/app/catalogue?devis=2");
    }
  } finally {
    await mobile.close();
  }
}
