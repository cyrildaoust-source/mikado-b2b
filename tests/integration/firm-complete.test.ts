import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import { completeFirm, FirmIssueError, getFirm } from "../../app/services/firm.server";

// Constat 13 : « Mon bureau » complété depuis la fenêtre du PDF, avec la
// validation de la page ; l'écran dit ce qui manque encore.

const form = (o: Record<string, string>) => ({ get: (k: string) => o[k] ?? null });
const mail = () => `firm-${Date.now()}-${Math.random()}@test.be`;

test("compléter Mon bureau : ce qui manque encore, un champ refusé nommé", async () => {
  const u = await db.user.create({ data: { email: mail(), name: "Ana", role: "architect" } });
  const missing = await completeFirm(u.id, form({ name: "Atelier Ana", legalForm: "SRL" }));
  assert.deepEqual(missing, [
    "le numéro d'entreprise",
    "l'adresse",
    "l'IBAN du compte qui reçoit les acomptes",
  ]);

  await assert.rejects(
    () => completeFirm(u.id, form({ iban: "BE00 0000" })),
    (e) => e instanceof FirmIssueError && e.field === "iban",
  );
  assert.equal((await getFirm(u.id)).iban, "", "rien n'est gardé d'une saisie refusée");

  const done = await completeFirm(
    u.id,
    form({
      vat: "BE0123456789",
      street: "Rue Test 1",
      postalCode: "1180",
      city: "Uccle",
      country: "BE",
      iban: "BE68 5390 0754 7034",
    }),
  );
  assert.deepEqual(done, []);
  // Le nom déjà rempli ne change plus depuis le devis.
  await completeFirm(u.id, form({ name: "Autre nom" }));
  assert.equal((await getFirm(u.id)).name, "Atelier Ana");
});

test("compléter Mon bureau : un collègue ne modifie pas la fiche", async () => {
  const owner = await db.user.create({ data: { email: mail(), name: "Olga", role: "architect" } });
  const junior = await db.user.create({
    data: { email: mail(), name: "Jules", role: "architect", officeId: owner.id },
  });
  await assert.rejects(() => completeFirm(junior.id, form({ name: "Atelier J" })), /Seule la personne/);
});
