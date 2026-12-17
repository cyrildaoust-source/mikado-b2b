import assert from "node:assert/strict";
import { ouvrir } from "./ouvrir.mjs";

async function déposer(cible, type = "image/png") {
  await cible.evaluate(async (zone, format) => {
    const transfert = new DataTransfer();
    const image = await (await fetch("/apercu-lien.png")).blob();
    transfert.items.add(new File([image], "salon.png", { type: format }));
    for (const nom of ["dragenter", "dragover", "drop"]) {
      const évènement = new DragEvent(nom, { dataTransfer: transfert, bubbles: true, cancelable: true });
      zone.dispatchEvent(évènement);
      if (!évènement.defaultPrevented) throw Error("Dépôt non pris en charge " + nom);
    }
  }, type);
}

export default async function (browser, base) {
  const page = await ouvrir(browser, base, "/app/quotes/3");
  const pièces = page.locator(".room-entry");
  const dialogue = page.getByRole("dialog");
  const photo = (n) => pièces.nth(n).locator(".project-preview img");
  const photos = () => pièces.locator(".project-preview img").evaluateAll((images) => images.map((i) => i.src));
  const enregistrer = () => page.getByText(/^Enregistré le /).waitFor();
  const ouvrirPhoto = async (n) => {
    await pièces.nth(n).hover();
    await pièces.nth(n).locator(".room-camera").click();
    await dialogue.getByRole("button", { name: "Choisir une photo" }).waitFor();
    assert.equal(await dialogue.locator("input[type=file]:visible").count(), 0);
  };
  const vérifier = async (n) => {
    await pièces.nth(n).locator('.project-preview img[src^="/app/quotes/3/moodboard/image/"]').waitFor();
    await photo(n).evaluate((img) => img.decode());
    await enregistrer();
  };
  try {
    const initiales = await photos();
    assert.equal(initiales.length, 3);
    await ouvrirPhoto(0);
    const zone = dialogue.locator(".room-photo-drop");
    await déposer(zone, "application/pdf");
    await dialogue.getByRole("alert").waitFor();
    assert.deepEqual(await photos(), initiales);
    await déposer(zone);
    await vérifier(0);
    await déposer(photo(1));
    await vérifier(1);
    await ouvrirPhoto(2);
    const choix = page.waitForEvent("filechooser");
    await dialogue.getByRole("button", { name: "Choisir une photo" }).click();
    await (await choix).setFiles("public/apercu-lien.png");
    await vérifier(2);
    const modifiées = await photos();
    assert.equal(new Set(modifiées).size, 3);
    await page.reload({ waitUntil: "networkidle" });
    assert.deepEqual(await photos(), modifiées);
    await ouvrirPhoto(0);
    await dialogue.getByRole("button", { name: "Revenir à la photo automatique" }).click();
    await pièces.nth(0).locator(".project-preview:not([data-landscape]) img").waitFor();
    await enregistrer();
    await page.reload({ waitUntil: "networkidle" });
    assert.deepEqual(await photos(), [initiales[0], modifiées[1], modifiées[2]]);
  } finally {
    await page.close();
  }
}
