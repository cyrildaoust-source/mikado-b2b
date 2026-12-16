import assert from "node:assert/strict";
import { ouvrir } from "./ouvrir.mjs";

export default async function (browser, base) {
  const page = await ouvrir(browser, base, "/app/catalogue/201?devis=1", { width: 375, height: 812 });
  const panneau = page.getByRole("dialog", { name: "Échantillons à demander" });
  const envoi = panneau.getByRole("radio", { name: "À m'envoyer" });
  const bouton = (zone, name) => zone.getByRole("button", { name });
  const demander = (zone, n) => bouton(zone, new RegExp(`^Demander ${n} échantillon`));
  let selection;
  try {
    await bouton(page, /^Échantillon/).tap();
    await demander(panneau, 1).waitFor();
    await envoi.tap();
    await panneau.getByLabel("Projet (facultatif)").fill("Atelier");
    await panneau.getByLabel("À recevoir avant").fill("2030-07-12");
    await panneau.getByLabel("Message (facultatif)").fill("Portail bleu");

    // Relire la demande jusqu'au dernier champ, y compris sur un écran court.
    const confirmation = page.getByRole("alertdialog", { name: "Envoyer la demande ?" });
    await page.setViewportSize({ width: 568, height: 320 });
    await demander(panneau, 1).tap();
    await confirmation.waitFor();
    assert.match(await confirmation.getByRole("listitem").innerText(), /Moss 0014/);
    for (const texte of ["Atelier", "À m'envoyer", "12 juillet 2030", "Portail bleu"]) {
      await confirmation.getByText(texte, { exact: true }).waitFor();
    }
    await bouton(confirmation, "Annuler").tap();
    await page.setViewportSize({ width: 375, height: 812 });
    assert.equal(await panneau.getByLabel("Message (facultatif)").inputValue(), "Portail bleu");

    // Retirer la dernière ligne puis annuler dans le dialogue lui-même.
    await bouton(panneau, /^Retirer /).tap();
    await bouton(panneau, "Annuler").tap();
    await demander(panneau, 1).waitFor();
    assert.equal(await panneau.getByLabel("Projet (facultatif)").inputValue(), "Atelier");
    await bouton(panneau, "Fermer").tap();

    // Deux écrans du même compte, un seul panier, deux brouillons distincts.
    selection = await ouvrir(browser, base, "/app/selection");
    await demander(selection, 1).waitFor();
    assert.equal(await selection.getByLabel("Projet (facultatif)").inputValue(), "");
    await page.getByRole("radio", { name: "Tissu catégorie 3" }).tap();
    await bouton(page, /^Échantillon/).tap();
    await demander(panneau, 2).waitFor();
    await bouton(selection, /^Demander .*échantillon/).click();
    const recap = selection.getByRole("alertdialog", { name: "Envoyer la demande ?" });
    await recap.getByText(/2 échantillons partent/).waitFor();
    assert.equal(await recap.getByRole("listitem").count(), 2);
    await recap.getByText("Je passe au magasin d'Uccle", { exact: true }).waitFor();
    assert.doesNotMatch(await recap.innerText(), /Portail bleu|Atelier|12 juillet 2030/);
    await bouton(recap, "Annuler").click();

    // Lien vers une autre finition du même produit, avec le devis cible.
    await panneau.getByRole("listitem").filter({ hasText: "Moss 0014" }).getByRole("link", { name: /Develius/ }).tap();
    await panneau.waitFor({ state: "hidden" });
    await page.getByRole("radio", { name: "Moss 0014", checked: true }).waitFor();
    assert.equal(new URL(page.url()).searchParams.get("devis"), "1");
    await page.reload({ waitUntil: "networkidle" });
    await bouton(page, /^Dans vos échantillons/).tap();
    await demander(panneau, 2).waitFor();
    assert.ok(await envoi.isChecked());
    assert.equal(await panneau.getByLabel("Projet (facultatif)").inputValue(), "Atelier");
    assert.equal(await panneau.getByLabel("À recevoir avant").inputValue(), "2030-07-12");
    assert.equal(await panneau.getByLabel("Message (facultatif)").inputValue(), "Portail bleu");
  } finally {
    await selection?.close();
    await page.close();
  }
}
