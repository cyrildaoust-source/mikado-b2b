import { test } from "node:test";
import assert from "node:assert/strict";
import { promises as dns } from "node:dns";

// Adresse du client vérifiée avant l'envoi (test complet du 14/12/2026).
test("domaine de messagerie : inexistant refusé, panne DNS jamais bloquante", async (t) => {
  const { mailDomainExists } = await import("../app/services/mail-domain.server");
  const err = (code: string) => Object.assign(new Error(code), { code });
  const mx = t.mock.method(dns, "resolveMx", async () => [{ exchange: "mx.example.be", priority: 10 }]);
  const a = t.mock.method(dns, "resolve", async () => ["192.0.2.1"]);
  assert.equal(await mailDomainExists("anne@example.be"), true);
  assert.equal(await mailDomainExists("pas-une-adresse"), false);

  mx.mock.mockImplementation(async () => { throw err("ENOTFOUND"); });
  a.mock.mockImplementation(async () => { throw err("ENOTFOUND"); });
  assert.equal(await mailDomainExists("anne@gmial.coom"), false);

  // Pas de MX mais une adresse : le courrier y va.
  mx.mock.mockImplementation(async () => { throw err("ENODATA"); });
  a.mock.mockImplementation(async () => ["192.0.2.1"]);
  assert.equal(await mailDomainExists("anne@example.be"), true);

  // Panne ou lenteur du DNS : on laisse partir.
  mx.mock.mockImplementation(async () => { throw err("ETIMEOUT"); });
  assert.equal(await mailDomainExists("anne@example.be"), true);
  mx.mock.mockImplementation(() => new Promise<never>(() => {}));
  assert.equal(await mailDomainExists("anne@example.be", 20), true);
});
