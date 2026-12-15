import test from "node:test";
import assert from "node:assert/strict";
import { accessState, lastActivity } from "../app/domain/access-state";

test("état d'accès : une architecte qui a créé des devis n'est plus en invitation (relecture 5, défaut 21)", () => {
  const s = accessState({ active: true, hasPassword: false, lastLoginAt: null, lastQuoteAt: "2026-12-10T09:00:00Z" });
  assert.equal(s.kind, "active");
  assert.equal(s.kind === "active" && s.at.toISOString(), "2026-12-10T09:00:00.000Z");
});

test("état d'accès : connexion par lien sans mot de passe = active", () => {
  assert.equal(accessState({ active: true, hasPassword: false, lastLoginAt: new Date("2026-12-01") }).kind, "active");
});

test("état d'accès : sans activité, invitation en attente ou prête selon le mot de passe", () => {
  assert.equal(accessState({ active: true, hasPassword: false, lastLoginAt: null, lastQuoteAt: null }).kind, "invited");
  assert.equal(accessState({ active: true, hasPassword: true, lastLoginAt: null }).kind, "ready");
});

test("état d'accès : accès retiré l'emporte sur l'activité", () => {
  assert.equal(accessState({ active: false, hasPassword: true, lastLoginAt: new Date() }).kind, "revoked");
});

test("dernière activité : la plus récente des deux", () => {
  assert.equal(
    lastActivity({ lastLoginAt: "2026-11-01T00:00:00Z", lastQuoteAt: "2026-12-01T00:00:00Z" })?.toISOString(),
    "2026-12-01T00:00:00.000Z",
  );
  assert.equal(lastActivity({ lastLoginAt: null, lastQuoteAt: null }), null);
});
