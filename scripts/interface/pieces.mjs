import assert from "node:assert/strict";

// Mesurer dans la barre du devis pour ne pas confondre un retour à la ligne
// avec le défilement provoqué par la prise de focus au clavier.
export async function basculerPieces(toggle, ouvrir) {
  const page = toggle.page();
  const position = (ouvert) => {
    const name = ouvert ? /^(Tout replier|Collapse all|Alles inklappen)$/ : /^(Tout déplier|Expand all|Alles uitklappen)$/;
    return toggle.and(page.getByRole("button", { name, expanded: ouvert })).evaluate((button) => {
      const bar = button.closest(".section-toolbar");
      const title = bar.querySelector("h2").getBoundingClientRect();
      const rect = button.getBoundingClientRect();
      const offset = rect.top + rect.height / 2 - title.top - title.height / 2;
      if (rect.left < title.right || Math.abs(offset) > 1)
        throw new Error("La commande de repli doit rester à côté du titre Produits");
      const origin = bar.getBoundingClientRect();
      if (rect.right > origin.right + 1) throw new Error("La commande déborde de la barre Produits");
      return { x: rect.left - origin.left, y: rect.top - origin.top, width: rect.width };
    });
  };
  const before = await position(!ouvrir);
  await toggle.press("Enter");
  const after = await position(ouvrir);
  assert(Math.abs(before.width - after.width) <= 1, "La largeur du bouton a changé");
  assert(Math.abs(before.x - after.x) <= 1 && Math.abs(before.y - after.y) <= 1,
    `La commande de repli a bougé à ${page.viewportSize().width} px (${JSON.stringify({ before, after })})`);
  assert(await toggle.evaluate((button) => button === document.activeElement), "Focus perdu au repli des pièces");
}

export async function ouvrirGalerie(page) {
  assert.equal(await page.locator(".devis-sommaire :is(.project-views, .product-view-gallery, .product-view-list)").count(), 0);
  assert.equal(await page.locator(".gallery-product:visible").count(), 0);
  const project = page.getByRole("button", { name: /^(Projet|Project)$/ });
  await project.scrollIntoViewIfNeeded();
  await project.press("Enter");
  const item = page.getByRole("menuitem", { name: /^(Galerie de produits|Product gallery|Productgalerij)$/ });
  await item.press("Enter");
  await item.waitFor({ state: "hidden" });
  await page.locator(".gallery-product:visible").first().waitFor();
  const back = page.locator(".product-view-list");
  await back.and(page.locator(":focus")).waitFor();
  assert.equal(await back.getAttribute("aria-pressed"), null);
}
