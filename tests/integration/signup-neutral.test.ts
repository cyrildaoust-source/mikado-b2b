import test from "node:test";
import { PHONE_MESSAGE } from "../../app/domain/form-messages";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import { handleSignup } from "../../app/services/signup.server";
import { setViesLookup } from "../../app/services/vies.server";
import { setMailTransport, type Mail } from "../../app/services/mail.server";

// Audit, constat 64 : adresse connue ou inconnue, l'écran et le code HTTP sont
// les mêmes ; seul le titulaire reçoit la marche à suivre, une fois par jour.
process.env.SHOPIFY_APP_URL = "https://pro.example";
const mail = () => `n-${Date.now()}-${Math.random()}@test.be`;
function vat() {
  const head = String(Math.floor(Math.random() * 9e7) + 1e6).padStart(8, "0");
  return `BE0${head.slice(0, 7)}${String(97 - (Number(`0${head.slice(0, 7)}`) % 97)).padStart(2, "0")}`;
}
const request = (email: string, ip: string) =>
  new Request("https://pro.example/inscription", {
    method: "POST",
    headers: { origin: "https://pro.example", "x-real-ip": ip, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ firstName: "Léa", lastName: "Test", profession: "architecte", firm: "Atelier", email, vat: vat(), phone: "0470 00 00 00", terms: "on" }),
  });

test("inscription : même réponse pour une adresse connue et une adresse neuve", async () => {
  setViesLookup(async () => ({ status: "unavailable", reason: "test" }));
  const sent: Mail[] = [];
  setMailTransport(async (m) => (sent.push(m), { sent: true as const, id: "t" }));
  try {
    const known = await db.user.create({ data: { email: mail(), name: "Léa Connue", role: "architect" } });
    const fresh = await handleSignup(request(mail(), "10.9.0.1"), null);
    const again = await handleSignup(request(known.email, "10.9.0.2"), null);
    assert.deepEqual(again, fresh);
    assert.deepEqual(fresh, { done: "received" });

    const toHolder = sent.filter((m) => m.to.includes(known.email));
    assert.equal(toHolder.length, 1);
    assert.match(toHolder[0].text, /déjà un accès/);
    assert.match(toHolder[0].text, /mot-de-passe-oublie/);
    // Deuxième essai dans la journée : pas de second e-mail au titulaire.
    await handleSignup(request(known.email, "10.9.0.3"), null);
    assert.equal(sent.filter((m) => m.to.includes(known.email)).length, 1);
    assert.equal(await db.referralRequest.count({ where: { email: known.email } }), 0);
  } finally {
    setMailTransport(null);
    setViesLookup(null);
  }
});

test("inscription : sans la case des conditions d'utilisation, rien n'est enregistré", async () => {
  const email = mail();
  const r = new Request("https://pro.example/inscription", {
    method: "POST",
    headers: { origin: "https://pro.example", "x-real-ip": "10.9.0.9", "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ firstName: "Léa", lastName: "Test", profession: "architecte", firm: "Atelier", email, vat: vat(), phone: "0470 00 00 00" }),
  });
  // L'erreur nomme son champ et renvoie les réponses (Cyril, 13/12/2026).
  const refused = await handleSignup(r, null);
  assert.ok("error" in refused);
  assert.equal(refused.error, "Cochez la case des conditions d'utilisation pour créer votre accès.");
  assert.equal(refused.field, "terms");
  assert.equal(refused.values?.firm, "Atelier");
  assert.equal(await db.referralRequest.count({ where: { email } }), 0);
});

test("inscription : profession et téléphone exigés (Cyril, 13/12/2026)", async () => {
  const email = mail();
  const send = (extra: Record<string, string>) =>
    handleSignup(
      new Request("https://pro.example/inscription", {
        method: "POST",
        headers: { origin: "https://pro.example", "x-real-ip": "10.9.0.10", "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ firstName: "Léa", lastName: "Test", firm: "Atelier", email, vat: vat(), terms: "on", ...extra }),
      }),
      null,
    );
  // Erreur, champ visé et réponses gardées (Cyril, 13/12/2026).
  const refusal = async (extra: Record<string, string>) => {
    const r = await send(extra);
    assert.ok("error" in r);
    assert.equal(r.values?.firstName, "Léa");
    return { error: r.error, field: r.field };
  };
  assert.deepEqual(await refusal({ phone: "0470000000" }), {
    error: "Dites-nous quelle est votre profession.",
    field: "profession",
  });
  assert.deepEqual(await refusal({ phone: "0470000000", profession: "autre" }), {
    error: "Précisez votre profession.",
    field: "professionOther",
  });
  assert.deepEqual(await refusal({ profession: "decorateur" }), {
    error: PHONE_MESSAGE,
    field: "phone",
  });
  assert.equal(await db.referralRequest.count({ where: { email } }), 0);
});
