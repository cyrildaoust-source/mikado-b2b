import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import { purgeSecurityTraces } from "../../app/services/activity.server";
import { pseudonym } from "../../app/services/pseudonym.server";
import { createReferralRequest } from "../../app/services/referral.server";
import { setViesLookupForTests } from "../../app/services/vies.server";

const day = 86400_000;
function vat() {
  const head = String(Math.floor(Math.random() * 9e7) + 1e6).padStart(8, "0");
  return `BE0${head.slice(0, 7)}${String(97 - (Number(`0${head.slice(0, 7)}`) % 97)).padStart(2, "0")}`;
}

test("compteurs et IP : empreintes seulement, purgés à échéance", async () => {
  setViesLookupForTests(async () => ({ status: "unavailable", reason: "test" }));
  const email = `ret-${Date.now()}@test.be`;
  await createReferralRequest(null, { firstName: "Ana", lastName: "Test", firm: "Atelier Ana", email, vat: vat() }, "203.0.113.7");
  const r = await db.referralRequest.findFirstOrThrow({ where: { email } });
  assert.doesNotMatch(r.ip, /203\.0\.113\.7/);
  assert.equal(r.ip, pseudonym("ip", "203.0.113.7"));
  assert.equal(pseudonym("email", "A@B.be"), pseudonym("email", "a@b.be"));

  const now = new Date();
  const old = new Date(now.getTime() - 40 * day);
  await db.referralRequest.update({ where: { id: r.id }, data: { createdAt: old } });
  const k = (n: string) => `test-${Date.now()}-${n}`;
  await db.authThrottle.createMany({
    data: [
      { key: k("ancien"), failures: 3, windowStart: new Date(now.getTime() - 8 * day) },
      { key: k("verrou"), failures: 9, windowStart: new Date(now.getTime() - 8 * day), lockedUntil: new Date(now.getTime() + day) },
      { key: k("recent"), failures: 1, windowStart: new Date(now.getTime() - day) },
    ],
  });
  await db.rateCounter.createMany({
    data: [
      { key: k("compteur-ancien"), count: 2, windowStart: new Date(now.getTime() - 8 * day) },
      { key: k("compteur-recent"), count: 2, windowStart: new Date(now.getTime() - day) },
    ],
  });
  await purgeSecurityTraces(now);
  const left = (await db.authThrottle.findMany({ where: { key: { startsWith: "test-" } } })).map((t) => t.key.split("-").pop());
  assert.deepEqual(left.sort(), ["recent", "verrou"]);
  const counters = (await db.rateCounter.findMany({ where: { key: { startsWith: "test-" } } })).map((c) => c.key.split("-").slice(-2).join("-"));
  assert.deepEqual(counters, ["compteur-recent"]);
  const after = await db.referralRequest.findUniqueOrThrow({ where: { id: r.id } });
  assert.equal(after.ip, "");
  assert.equal(after.email, email);
  setViesLookupForTests(null);
});
