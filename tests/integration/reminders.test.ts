import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import { emptyQuote } from "../../app/domain/quote";
import { createQuote } from "../../app/services/quotes.server";
import { remindOverdue, SIGN_HOURS } from "../../app/services/decision.server";
import { backlogHealth } from "../../app/services/jobs.server";
import { setMailTransport, type Mail } from "../../app/services/mail.server";

// Audit, constat 92 : horloge fictive, 51 dossiers, avant et après l'échéance,
// passage à l'heure d'été. Aucun rappel oublié ni en double.
const shop = `rappels-${Date.now()}.local`;

async function decision(acceptedAt: Date) {
  const s = { ...emptyQuote(), client: "Client fictif", project: "Projet fictif" };
  const q = await createQuote(shop, s);
  const r = await db.revision.findFirstOrThrow({ where: { quoteId: q.id } });
  return db.quoteDecision.create({
    data: {
      quoteId: q.id,
      revisionId: r.id,
      choices: "{}",
      clientFirstName: "Client",
      clientLastName: "Fictif",
      acceptedAt,
      net: 100,
      tax: 21,
      gross: 121,
      deadline: new Date(acceptedAt.getTime() + SIGN_HOURS * 3600_000),
    },
  });
}

test("51 dossiers échus : tous rappelés en un passage, du plus ancien, une seule fois", async () => {
  const base = new Date("2027-01-10T08:00:00Z");
  const ds = [];
  for (let i = 0; i < 51; i++) ds.push(await decision(new Date(base.getTime() - (60 + i) * 3600_000)));
  const mine = new Set(ds.map((d) => d.id));
  const sent: Mail[] = [];
  setMailTransport(async (m) => (sent.push(m), { sent: true, id: `sim-${sent.length}` }));
  try {
    const before = await backlogHealth(base);
    assert.ok(before.overdue >= 51);
    await remindOverdue(base);
    const keys = sent.flatMap((m) => {
      const k = m.idempotencyKey!;
      return mine.has(Number(k.split("-")[1])) ? [k] : [];
    });
    assert.equal(keys.filter((k) => k.endsWith("-architect") || k.endsWith("-mikado")).length, 51, "un rappel par dossier (Mikado Deco, pas d'architecte)");
    // Le plus ancien d'abord.
    const order = keys.map((k) => Number(k.split("-")[1]));
    assert.equal(order[0], ds[50].id);
    const again = sent.length;
    await remindOverdue(new Date(base.getTime() + 24 * 3600_000));
    assert.equal(sent.filter((m) => mine.has(Number(m.idempotencyKey!.split("-")[1]))).length, 51, "aucun doublon au passage suivant");
    assert.ok(sent.length >= again);
    const ids = [...mine];
    assert.equal(await db.quoteDecision.count({ where: { id: { in: ids }, remindedAt: null } }), 0);
  } finally {
    setMailTransport(null);
  }
});

test("avant l'échéance : un avis la veille, puis le rappel après ; heure d'été comprise", async () => {
  // Accord le vendredi 26 mars 2027 à 10 h (heure d'hiver) : échéance 48 h plus
  // tard, le dimanche 28 mars à 11 h heure d'été (passage à 2 h → 3 h).
  const accepted = new Date("2027-03-26T09:00:00Z");
  const d = await decision(accepted);
  assert.equal(d.deadline.toISOString(), "2027-03-28T09:00:00.000Z");
  assert.match(
    d.deadline.toLocaleString("fr-BE", { timeZone: "Europe/Brussels", timeStyle: "short" }),
    /11:00/,
  );
  const sent: Mail[] = [];
  setMailTransport(async (m) => (sent.push(m), { sent: true, id: `sim-${sent.length}` }));
  const mine = () => sent.flatMap((m) => (m.idempotencyKey?.startsWith(`decision-${d.id}-`) ? [m.idempotencyKey] : []));
  try {
    // Passage quotidien 7 h UTC.
    await remindOverdue(new Date("2027-03-27T07:00:00Z")); // 26 h avant : rien
    assert.deepEqual(mine(), []);
    await remindOverdue(new Date("2027-03-28T07:00:00Z")); // 2 h avant : l'avis
    assert.deepEqual(mine(), [`decision-${d.id}-soon`]);
    await remindOverdue(new Date("2027-03-28T08:59:59Z")); // encore avant : rien de plus
    assert.deepEqual(mine(), [`decision-${d.id}-soon`]);
    await remindOverdue(new Date("2027-03-28T09:00:00Z")); // à l'échéance : le rappel
    assert.deepEqual(mine(), [`decision-${d.id}-soon`, `decision-${d.id}-mikado`]);
    await remindOverdue(new Date("2027-03-29T07:00:00Z"));
    assert.equal(mine().length, 2, "aucun doublon");
    assert.match(sent.find((m) => m.idempotencyKey === `decision-${d.id}-soon`)!.text, /sans lien avec la validité/);
  } finally {
    setMailTransport(null);
  }
});
