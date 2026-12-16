import assert from "node:assert/strict";
import { ouvrir } from "./ouvrir.mjs";

const panier = /\/app\/echantillons\/panier(?:\.data)?(?:\?|$)/;
const ecriture = (r) => r.method() === "POST" && panier.test(r.url());

async function retraitPendantReprise(page, finition) {
  // La même finition est déjà en base et dans un ancien panier de ce navigateur.
  await page.getByLabel("Projet (facultatif)").fill("Bibliothèque");
  await page.evaluate((article) => localStorage.setItem("mikado-selection-v1", JSON.stringify([article])), finition);

  const retirer = page.getByRole("button", { name: /^Retirer .*Moss 0014/ });
  const lecture = Promise.withResolvers();
  const reprise = Promise.withResolvers();
  let relectures = 0;

  await page.route("**/selection-legacy-*.js*", (r) => lecture.promise.then(() => r.continue()), { times: 1 });
  await page.route(panier, async (r) => {
    if (r.request().method() === "GET") relectures++;
    else await reprise.promise;
    await r.continue();
  });

  async function verifierLecture() {
    const reponse = await page.reload({ waitUntil: "domcontentloaded" });

    assert.match(await reponse.text(), /<button[^>]*aria-label="Retirer [^"]*Moss 0014/);
    // Le brouillon restauré atteste que l'hydratation a eu lieu.
    await page.waitForFunction(() => document.querySelector('input[name="project"]')?.value === "Bibliothèque");
    await retirer.waitFor();
    assert.ok(await retirer.isDisabled(), "Retrait possible pendant la lecture de l'ancien panier");

    lecture.resolve();
  }

  try {
    const [envoi] = await Promise.all([page.waitForRequest(ecriture), verifierLecture()]);

    assert.equal(envoi.postDataJSON().intent, "import");
    assert.ok(await retirer.isDisabled(), "Retrait possible pendant l'import du panier");
  } finally {
    lecture.resolve();
    reprise.resolve();
  }

  await retirer.click();
  await page.getByText("Échantillon retiré.", { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem("mikado-selection-v1")), null);
  await page.reload({ waitUntil: "networkidle" });
  assert.equal(await retirer.count(), 0, "La reprise a rétabli la finition retirée");
  assert.equal(await page.getByRole("button", { name: /^Retirer / }).count(), 1);
  assert.equal(await page.getByLabel("Projet (facultatif)").inputValue(), "Bibliothèque");
  assert.equal(relectures, 0, "Le panier déjà rendu par le serveur a été relu séparément");
}

export default async function (browser, base) {
  const page = await ouvrir(browser, base, "/app/catalogue/201?devis=1", { width: 375, height: 812 });
  const panneau = page.getByRole("dialog", { name: "Échantillons à demander" });
  const envoi = panneau.getByRole("radio", { name: "À m'envoyer" });
  const bouton = (zone, name) => zone.getByRole("button", { name });
  const demander = (zone, n) => bouton(zone, new RegExp(`^Demander ${n} échantillon`));
  let selection;
  try {
    const [ajout] = await Promise.all([page.waitForRequest(ecriture), bouton(page, /^Échantillon/).tap()]);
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
    assert.equal(new URL(selection.url()).pathname, "/app/echantillons");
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

    await retraitPendantReprise(selection, JSON.parse(ajout.postDataJSON().item));

    // Depuis le nuancier, réintégrer une finition au même panier sans changer de devis.
    await selection.goto(base + "/app/echantillons?devis=1&q=Develius", { waitUntil: "networkidle" });
    const modele = selection.locator(".mk-collection > li").filter({ hasText: "EV8H" });
    await modele.getByRole("button", { name: "Moss 0014", pressed: false }).click();
    await modele.getByRole("button", { name: "Moss 0014", pressed: true }).waitFor();
    await selection.getByRole("link", { name: /Ma sélection.*2/ }).click();
    await demander(selection, 2).waitFor();
    assert.equal(new URL(selection.url()).searchParams.get("devis"), "1");
    assert.equal(await selection.getByLabel("Projet (facultatif)").inputValue(), "Bibliothèque");
  } finally {
    await selection?.close();
    await page.close();
  }
}
