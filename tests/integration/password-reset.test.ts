import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import {
  completePasswordReset,
  findPasswordReset,
  hashPassword,
  login,
  RESET,
  requestPasswordReset,
  THROTTLE,
} from "../../app/services/auth.server";
import { setMailTransport, type Mail } from "../../app/services/mail.server";

// Mot de passe oublié en libre-service (Cyril, 04/12/2026).
process.env.SESSION_SECRET ||= "s".repeat(40);
process.env.SHOPIFY_APP_URL = "https://pro.example";
RESET.minResponseMs = 0;

const sent: Mail[] = [];
setMailTransport(async (m) => {
  sent.push(m);
  return { sent: true, id: "t" };
});
const req = (ip: string) =>
  new Request("https://pro.example/mot-de-passe-oublie", {
    method: "POST",
    headers: { "x-real-ip": ip, origin: "https://pro.example" },
  });
const tokenOf = (m: Mail) => m.text.match(/nouveau-mot-de-passe\/(\S+)/)![1];

test("le lien part à l'adresse du compte et change le mot de passe une seule fois", async () => {
  sent.length = 0;
  const u = await db.user.create({
    data: {
      email: "oubli@test.be",
      name: "Oubli",
      passwordHash: await hashPassword("ancien-mot-de-passe"),
    },
  });
  await requestPasswordReset(req("10.1.0.1"), "  Oubli@Test.be ");
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].to, ["oubli@test.be"]);
  assert.match(sent[0].text, /https:\/\/pro\.example\/nouveau-mot-de-passe\//);
  const token = tokenOf(sent[0]);
  // Seule l'empreinte est en base.
  assert.equal(
    await db.passwordReset.count({ where: { tokenHash: token } }),
    0,
  );
  assert.ok(await findPasswordReset(token));

  await assert.rejects(
    () => completePasswordReset(token, "court"),
    /10 caractères/,
  );
  assert.equal(
    await completePasswordReset(token, "nouveau-mot-de-passe"),
    u.id,
  );
  assert.equal(await findPasswordReset(token), null);
  await assert.rejects(
    () => completePasswordReset(token, "encore-un-autre-mot"),
    /plus valable/,
  );
  assert.equal(
    await login(
      req("10.1.0.2"),
      "oubli@test.be",
      "ancien-mot-de-passe",
      "/app",
    ),
    null,
  );
  assert.equal(
    (
      await login(
        req("10.1.0.3"),
        "oubli@test.be",
        "nouveau-mot-de-passe",
        "/app",
      )
    )?.status,
    302,
  );
});

test("adresse inconnue ou compte désactivé : rien ne part, même réponse", async () => {
  sent.length = 0;
  await db.user.create({
    data: { email: "ferme@test.be", name: "Fermé", active: false },
  });
  await requestPasswordReset(req("10.2.0.1"), "personne@test.be");
  await requestPasswordReset(req("10.2.0.2"), "ferme@test.be");
  await requestPasswordReset(req("10.2.0.3"), "pas-une-adresse");
  assert.equal(sent.length, 0);
});

test("un lien de plus d'une heure ne sert plus", async () => {
  sent.length = 0;
  await db.user.create({ data: { email: "lent@test.be", name: "Lent" } });
  await requestPasswordReset(req("10.3.0.1"), "lent@test.be");
  const token = tokenOf(sent[0]);
  await db.passwordReset.updateMany({
    where: { user: { email: "lent@test.be" } },
    data: { expiresAt: new Date(Date.now() - 1) },
  });
  assert.equal(await findPasswordReset(token), null);
  await assert.rejects(
    () => completePasswordReset(token, "mot-de-passe-long"),
    /plus valable/,
  );
});

test("changer le mot de passe ferme les autres liens et lève le verrou de connexion", async () => {
  sent.length = 0;
  await db.user.create({
    data: {
      email: "bloque@test.be",
      name: "Bloqué",
      passwordHash: await hashPassword("ancien-mot-de-passe"),
    },
  });
  for (let i = 0; i < THROTTLE.perEmail; i++)
    await login(req(`10.4.0.${i}`), "bloque@test.be", "faux", "/app");
  await requestPasswordReset(req("10.4.1.1"), "bloque@test.be");
  await requestPasswordReset(req("10.4.1.2"), "bloque@test.be");
  const [first, second] = sent.map(tokenOf);
  await completePasswordReset(second, "nouveau-mot-de-passe");
  assert.equal(await findPasswordReset(first), null);
  assert.equal(
    (
      await login(
        req("10.4.2.1"),
        "bloque@test.be",
        "nouveau-mot-de-passe",
        "/app",
      )
    )?.status,
    302,
  );
});

test("trois demandes par adresse et par quart d'heure, puis plus rien ne part", async () => {
  sent.length = 0;
  await db.user.create({ data: { email: "insiste@test.be", name: "Insiste" } });
  for (let i = 0; i < RESET.perEmail + 2; i++)
    await requestPasswordReset(req(`10.5.0.${i}`), "insiste@test.be");
  assert.equal(sent.length, RESET.perEmail);
});

test("le nouveau mot de passe ferme aussi un lien de secours encore ouvert (audit du 12/12/2026)", async () => {
  sent.length = 0;
  const { createInvite, findInvite } = await import("../../app/services/auth.server");
  const u = await db.user.create({
    data: { email: "secours@test.be", name: "Secours", passwordHash: await hashPassword("ancien-mot-de-passe") },
  });
  const invite = await createInvite(u.id, "recovery");
  await requestPasswordReset(req("10.5.1.1"), "secours@test.be");
  await completePasswordReset(tokenOf(sent[0]), "nouveau-mot-de-passe");
  assert.equal(await findInvite(invite), null);
});
