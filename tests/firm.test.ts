import test from "node:test";
import assert from "node:assert/strict";
import { firmMissing, firmProblem, firmSchema, sniffImage } from "../app/services/firm.server";
import { displayName, ibanProblem, legalLines, normalizeIban } from "../app/domain/firm-legal";

test("fiche cabinet : TVA normalisée, e-mail vide admis", () => {
  const f = firmSchema.parse({
    name: " Atelier A ",
    address: "Rue X 1, 1180 Uccle",
    vat: "be 0123.456.789",
    phone: "",
    email: "",
    website: "",
  });
  assert.equal(f.name, "Atelier A");
  assert.equal(f.vat, "BE0123456789");
  assert.throws(() =>
    firmSchema.parse({ name: "", address: "", vat: "", email: "pas-un-mail" }),
  );
});

test("fiche cabinet : champs requis pour une proposition", () => {
  const full = { name: "n", address: "a", vat: "v", legalForm: "SRL", rpm: "Bruxelles", iban: "BE68539007547034" };
  assert.deepEqual(firmMissing({ ...full, name: "", vat: "" }), [
    "le nom du bureau",
    "le numéro d'entreprise",
  ]);
  assert.deepEqual(firmMissing(full), []);
  assert.deepEqual(firmMissing({ ...full, legalForm: "", rpm: "" }), [
    "la forme juridique",
  ]);
  // Le tribunal du RPM n'est plus demandé (Cyril, 05/12/2026).
  assert.deepEqual(firmMissing({ ...full, rpm: "" }), []);
  // Un indépendant n'a pas de RPM.
  assert.deepEqual(firmMissing({ ...full, legalForm: "PP", rpm: "" }), []);
  // L'IBAN reçoit l'acompte du client : requis depuis le 14/12/2026.
  assert.deepEqual(firmMissing({ ...full, iban: "" }), [
    "l'IBAN du compte qui reçoit les acomptes",
  ]);
});

test("mentions légales : nom avec la forme, RPM, IBAN et Ordre", () => {
  const f = { name: "Atelier A", legalForm: "SRL", rpm: "Bruxelles", iban: "BE68539007547034", bic: "", orderNumber: "B-12" };
  assert.equal(displayName(f), "Atelier A SRL");
  assert.equal(displayName({ ...f, name: "Atelier A srl" }), "Atelier A srl");
  assert.equal(displayName({ ...f, legalForm: "PP" }), "Atelier A");
  assert.deepEqual(legalLines(f), ["RPM Bruxelles", "IBAN BE68 5390 0754 7034", "Ordre des architectes n° B-12"]);
  assert.deepEqual(legalLines({ ...f, legalForm: "PP", iban: "", orderNumber: "" }), []);
  assert.deepEqual(legalLines({ ...f, bic: "GEBABEBB", orderNumber: "" }), ["RPM Bruxelles", "IBAN BE68 5390 0754 7034 · BIC GEBABEBB"]);
});

test("IBAN et BIC : contrôlés s'ils sont remplis", () => {
  assert.equal(ibanProblem("BE68539007547034"), null);
  assert.equal(ibanProblem("FR1420041010050500013M02606"), null);
  assert.match(ibanProblem("BE68539007547035")!, /n'existe pas/);
  assert.match(ibanProblem("BE6853900754703")!, /16 caractères/);
  assert.equal(normalizeIban("be68 5390 0754 7034"), "BE68539007547034");
  const base = { name: "A", address: "", vat: "BE0403170701", phone: "", email: "", website: "" };
  assert.match(firmProblem(firmSchema.parse({ ...base, iban: "be68 5390 0754 7035" }))!, /IBAN/);
  assert.match(firmProblem(firmSchema.parse({ ...base, bic: "GEB" }))!, /BIC/);
  assert.equal(firmProblem(firmSchema.parse({ ...base, iban: "", bic: "gebabebb" })), null);
  assert.equal(firmSchema.parse({ ...base, rpm: "RPM Liège" }).rpm, "Liège");
});

test("logo : le type vient du contenu, pas du nom", () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);
  const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0]);
  const webp = new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 ");
  assert.equal(sniffImage(png), "image/png");
  assert.equal(sniffImage(jpg), "image/jpeg");
  assert.equal(sniffImage(webp), "image/webp");
  assert.equal(sniffImage(new TextEncoder().encode("<svg onload=x>")), null);
});

test("retour vers le devis après « Mon bureau » : seulement un chemin de devis", async () => {
  const { quoteReturn, firmMissingFields } = await import("../app/services/firm.server");
  assert.equal(quoteReturn("/app/quotes/12"), "/app/quotes/12");
  for (const bad of ["https://exemple.be", "//exemple.be", "/app/quotes/12/../../x", "/app/cabinet", "", null])
    assert.equal(quoteReturn(bad), null);
  assert.deepEqual(
    firmMissingFields({ name: "A", address: "", vat: "", legalForm: "SRL", rpm: "Bruxelles" }),
    ["vat", "street", "iban"],
  );
});

test("indépendant : son nom tient lieu de nom de bureau (Cyril, 05/12/2026)", () => {
  const pp = { name: "", address: "a", vat: "v", legalForm: "PP", person: "Jeanne Dupont", iban: "BE68539007547034" };
  assert.deepEqual(firmMissing(pp), []);
  assert.deepEqual(firmMissing({ ...pp, person: "" }), ["le nom du bureau"]);
  assert.deepEqual(firmMissing({ ...pp, legalForm: "SRL" }), ["le nom du bureau"]);
  const f = { name: "", legalForm: "PP", rpm: "", iban: "", bic: "", orderNumber: "" };
  assert.equal(displayName(f, "Jeanne Dupont"), "Jeanne Dupont");
  assert.equal(displayName({ ...f, name: "Studio Lumen" }, "Jeanne Dupont"), "Studio Lumen");
  assert.deepEqual(legalLines(f, "Jeanne Dupont"), []);
  assert.deepEqual(legalLines({ ...f, name: "Jeanne Dupont" }, "jeanne dupont"), []);
  assert.deepEqual(legalLines({ ...f, name: "Studio Lumen" }, "Jeanne Dupont"), ["Titulaire : Jeanne Dupont"]);
  // Une société garde sa dénomination, jamais le nom de la personne.
  assert.equal(displayName({ ...f, name: "", legalForm: "SRL" }, "Jeanne Dupont"), "");
});

// Constat 13 (15/12/2026) : la fenêtre du PDF complète seulement les champs manquants.
test("bureau : la fenêtre du PDF ne change que les champs envoyés", async () => {
  const { withFirmFields } = await import("../app/services/firm.server");
  const firm = {
    name: "Atelier", street: "Rue Haute 1", box: "", postalCode: "1000", city: "Bruxelles", country: "BE",
    vat: "BE0123456789", legalForm: "", rpm: "Bruxelles", iban: "", bic: "GEBABEBB", orderNumber: "",
    phone: "02 000 00 00", email: "a@b.be", website: "", salesTermsUrl: "",
  };
  const form = new FormData();
  form.set("legalForm", "SRL");
  form.set("iban", "BE68 5390 0754 7034");
  form.set("phone", "pirate");
  const out = withFirmFields(firm, form);
  assert.equal(out.legalForm, "SRL");
  assert.equal(out.iban, "BE68 5390 0754 7034");
  assert.equal(out.phone, "02 000 00 00", "un champ hors de la fenêtre ne bouge pas");
  assert.equal(out.rpm, "Bruxelles");
  assert.equal(out.name, "Atelier");
});
