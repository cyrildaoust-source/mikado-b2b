import test from "node:test";
import assert from "node:assert/strict";
import {
  commissionLines,
  commissionOf,
  normalizeVat,
  sameVat,
  statementLines,
  isReferralCode,
  makeReferralCode,
  referralEnd,
  simulate,
  stageOf,
  totalsOf,
} from "../app/domain/referral";

test("code de lien : 8 caractères sans ambiguïté", () => {
  const code = makeReferralCode((n) => new Uint8Array(n).map((_, i) => i * 37));
  assert.equal(code.length, 8);
  assert.ok(isReferralCode(code));
  assert.ok(!/[01ilo]/.test(code));
  assert.ok(!isReferralCode("abc"));
  assert.ok(!isReferralCode("ABCDEFGH"));
  assert.ok(!isReferralCode("abcdefg1"));
});

test("commission : 2 % de la marchandise, arrondie au centime", () => {
  assert.equal(commissionOf(100000), 2000);
  assert.equal(commissionOf(12345), 247);
  assert.equal(simulate(3, 5000000), 300000);
  assert.equal(simulate(-1, 5000000), 0);
});

test("commission : à venir jusqu'au paiement, acquise une fois payée, dans les 12 mois", () => {
  const from = new Date("2026-01-15T10:00:00Z");
  assert.equal(referralEnd(from).toISOString(), "2027-01-15T10:00:00.000Z");
  const sale = (at: string, status: string, merchandise = 100000, paid = true) => ({
    quoteId: 1,
    signedAt: new Date(at),
    status,
    merchandise,
    paidAt: status === "invoiced" && paid ? new Date(at) : null,
  });
  const lines = commissionLines(
    [
      sale("2026-02-01T10:00:00Z", "signed"),
      sale("2026-03-01T10:00:00Z", "invoiced", 50000),
      sale("2026-01-10T10:00:00Z", "invoiced"), // avant l'arrivée
      sale("2027-01-16T10:00:00Z", "invoiced"), // après les 12 mois
      sale("2026-04-01T10:00:00Z", "accepted"), // pas contresigné
      sale("2026-05-01T10:00:00Z", "invoiced", 0), // rien de facturé
    ],
    from,
  );
  assert.deepEqual(
    lines.map((l) => [l.state, l.commission]),
    [
      ["earned", 1000],
      ["pending", 2000],
    ],
  );
  assert.deepEqual(totalsOf(lines), { earned: 1000, pending: 2000, volume: 150000 });
  assert.deepEqual(commissionLines([sale("2026-02-01T10:00:00Z", "signed")], null), []);
  // Facturée mais pas payée : à venir.
  assert.deepEqual(
    commissionLines([sale("2026-03-01T10:00:00Z", "invoiced", 50000, false)], from).map(
      (l) => l.state,
    ),
    ["pending"],
  );
});

test("avoir : réduit la base, annule la commission quand il couvre tout", () => {
  const from = new Date("2026-01-15T10:00:00Z");
  const paid = new Date("2026-03-10T10:00:00Z");
  const base = { quoteId: 1, signedAt: new Date("2026-03-01T10:00:00Z"), status: "invoiced", merchandise: 100000, paidAt: paid };
  const [partial] = commissionLines([{ ...base, credited: 25000 }], from);
  assert.deepEqual([partial.state, partial.base, partial.commission], ["earned", 75000, 1500]);
  const [full] = commissionLines([{ ...base, credited: 100000 }], from);
  assert.deepEqual([full.state, full.commission], ["cancelled", 0]);
});

test("relevé : rien deux fois, avoir après coup en négatif, payé après la date exclu", () => {
  const from = new Date("2026-01-15T10:00:00Z");
  const sale = (id: number, paidAt: string | null, credited = 0) => ({
    quoteId: id,
    decisionId: id,
    signedAt: new Date("2026-03-01T10:00:00Z"),
    status: "invoiced",
    merchandise: 100000,
    paidAt: paidAt ? new Date(paidAt) : null,
    credited,
  });
  const at = (lines: ReturnType<typeof commissionLines>) => lines.map((l) => ({ ...l, filleulId: 9 }));
  const until = new Date("2026-12-31T22:59:59Z");
  // Premier relevé : seule la facture payée avant la date entre.
  const first = statementLines(
    at(commissionLines([sale(1, "2026-04-01T12:00:00Z"), sale(2, "2027-01-05T12:00:00Z"), sale(3, null)], from)),
    new Map(),
    until,
  );
  assert.deepEqual(first.map((l) => [l.decisionId, l.commission]), [[1, 2000]]);
  // Relevé suivant, rien de neuf : vide.
  assert.deepEqual(
    statementLines(at(commissionLines([sale(1, "2026-04-01T12:00:00Z")], from)), new Map([[1, 2000]]), until),
    [],
  );
  // Avoir de 400 € après le premier relevé : ligne négative de 8 €.
  assert.deepEqual(
    statementLines(at(commissionLines([sale(1, "2026-04-01T12:00:00Z", 40000)], from)), new Map([[1, 2000]]), until).map(
      (l) => [l.decisionId, l.commission, l.merchandise],
    ),
    [[1, -800, 60000]],
  );
  // Avoir total : toute la commission revient.
  assert.deepEqual(
    statementLines(at(commissionLines([sale(1, "2026-04-01T12:00:00Z", 100000)], from)), new Map([[1, 2000]]), until).map(
      (l) => l.commission,
    ),
    [-2000],
  );
});

test("même numéro de TVA : pas de parrainage", () => {
  assert.equal(sameVat("BE 0123.456.789", "0123456789"), true);
  assert.equal(sameVat("BE0123456789", "BE0987654321"), false);
  assert.equal(sameVat("", ""), false);
  assert.equal(normalizeVat("be0123.456.789"), "0123456789");
});

test("étapes du filleul", () => {
  assert.equal(stageOf({ hasAccount: false, ready: false, sales: 0 }), "request");
  assert.equal(stageOf({ hasAccount: true, ready: false, sales: 0 }), "invited");
  assert.equal(stageOf({ hasAccount: true, ready: true, sales: 0 }), "active");
  assert.equal(stageOf({ hasAccount: true, ready: true, sales: 2 }), "selling");
});
