import assert from "node:assert/strict";

// Le premier choix du sommaire réaffiche toutes les pièces du devis.
export async function filtrerPieces(page, index = null, clavier = true) {
  const button = page.locator(".room-current");
  const open = (control) => clavier ? control.press("Enter") : control.click();
  await open(button);
  const menu = page.getByRole("menu", { name: "Filtrer par pièce" });
  const choices = menu.getByRole("menuitemradio");
  await menu.waitFor();
  assert.equal(await choices.count(), await page.locator(".room-tile").count() + 1);
  const choice = choices.nth(index === null ? 0 : index + 1);
  const label = await choice.innerText();
  await open(choice);
  await menu.waitFor({ state: "hidden" });
  // Radix rend le focus au bouton après la disparition du menu.
  if (clavier) await button.and(page.locator(":focus")).waitFor();
  assert.equal(await button.getAttribute("data-filtered"), String(index !== null));
  assert.equal(await button.innerText(), label);
}
