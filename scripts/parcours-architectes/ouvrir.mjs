export async function ouvrir(browser, base, chemin, { width = 1440, height = 900, mobile = width <= 820 } = {}) {
  const context = await browser.newContext({
    locale: "fr-BE", viewport: { width, height }, hasTouch: mobile, isMobile: mobile, serviceWorkers: "block",
  });
  context.setDefaultTimeout(12000);
  await context.route("**/*", (route) =>
    new URL(route.request().url()).origin === base ? route.continue() : route.abort(),
  );
  const page = await context.newPage();
  const reponse = await page.goto(base + chemin, { waitUntil: "networkidle", timeout: 20000 });
  if (!reponse?.ok()) throw Error(`${chemin} · HTTP ${reponse?.status()}`);
  return page;
}

export async function ouvrirPieces(page) {
  const boutons = page.locator(".room-preview");
  const total = await boutons.count();
  for (let i = 0; i < total; i++) await boutons.first().press("Enter");
}
