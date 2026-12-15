import { test } from "node:test";
import assert from "node:assert/strict";
import { isTechnicalError, publicMessage, TECHNICAL_MESSAGE } from "../app/services/errors.server";
import { stockCsv } from "../app/domain/sample-stock";

// Audit sécurité du 12/12/2026.

test("erreur montrée : un refus rédigé passe, une panne technique non", () => {
  assert.equal(publicMessage(Error("Ce lien a expiré."), "t"), "Ce lien a expiré.");
  const prisma = Object.assign(Error("Invalid `prisma.quoteDecision.create()` invocation in /var/task/x.js"), {
    name: "PrismaClientKnownRequestError",
    code: "P2002",
  });
  const silent = console.error;
  console.error = () => {};
  try {
    assert.equal(publicMessage(prisma, "t"), TECHNICAL_MESSAGE);
    assert.equal(publicMessage(Error("Can't reach database server at ep-x.neon.tech:5432"), "t"), TECHNICAL_MESSAGE);
    assert.equal(publicMessage(new SyntaxError("Unexpected token"), "t"), TECHNICAL_MESSAGE);
    assert.equal(publicMessage("texte", "t", "Repli."), "Repli.");
  } finally {
    console.error = silent;
  }
  assert.equal(isTechnicalError(Error("Vérifiez le formulaire.")), false);
});

test("CSV des échantillons : pas de formule Excel", () => {
  const csv = stockCsv("Marque", [
    // SAFETY: fixture partielle : le test n'exerce que ces champs.
    { model: '=HYPERLINK("http://x")', finish: "+1", group: "", kind: "swatch", held: true, reference: "@ref", note: "" } as never,
  ]);
  const row = csv.split("\r\n")[1];
  assert.match(row, /"'=HYPERLINK\(""http:\/\/x""\)"/);
  assert.match(row, /;'\+1;/);
  assert.match(row, /;'@ref;/);
});

test("un refus rédigé s'affiche tel quel, même s'il ressemble à une panne", async () => {
  const { UserRefusal } = await import("../app/domain/refusal");
  const refusal = new UserRefusal("La base de données de l'éditeur ne répond pas (invocation refusée).");
  assert.equal(isTechnicalError(refusal), false);
  assert.equal(publicMessage(refusal, "test"), refusal.message);
  const { ReferralRefused } = await import("../app/services/referral.server");
  assert.equal(isTechnicalError(new ReferralRefused("Code inconnu.")), false);
});
