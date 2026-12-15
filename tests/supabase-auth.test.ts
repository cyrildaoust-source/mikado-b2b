import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import {
  createSupabaseIdentity,
  updateSupabasePassword,
  verifySupabasePassword,
} from "../app/services/supabase-auth.server";

process.env.MIKADO_BACKEND = "supabase";
process.env.SUPABASE_URL = "https://testproject.supabase.co";
process.env.SUPABASE_SECRET_KEY = "sb_secret_test";
process.env.SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test";
const account = { supabaseId: randomUUID(), email: "atelier@auth.test" };
const user = { id: account.supabaseId, email: account.email };
const password = "mot-de-passe-de-test";

test("Auth utilise la clé publique pour la connexion et réserve la clé secrète aux comptes", async (t) => {
  const calls: string[] = [];
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    assert.equal(url.origin, process.env.SUPABASE_URL);
    assert.equal(request.redirect, "error");
    const login = url.pathname.endsWith("/token");
    const expected = login ? process.env.SUPABASE_PUBLISHABLE_KEY : process.env.SUPABASE_SECRET_KEY;
    assert.equal(request.headers.get("apikey"), expected);
    assert.equal(request.headers.get("authorization"), null);
    calls.push(`${request.method} ${url.pathname}${url.search}`);
    if (login) return Response.json({ user, access_token: "jeton-prive" });
    if (request.method === "POST")
      assert.deepEqual(await request.json(), { email: user.email, password, email_confirm: true });
    if (request.method === "PUT") assert.deepEqual(await request.json(), { password });
    return Response.json(user);
  });
  assert.equal(await createSupabaseIdentity(" Atelier@Auth.Test ", password), user.id);
  assert.equal(await verifySupabasePassword(account, password), true);
  await updateSupabasePassword(account, password);
  assert.deepEqual(calls, [
    "POST /auth/v1/admin/users",
    "POST /auth/v1/token?grant_type=password",
    `GET /auth/v1/admin/users/${user.id}`,
    `PUT /auth/v1/admin/users/${user.id}`,
  ]);
});

test("un lien de récupération ne peut modifier un autre compte Auth", async (t) => {
  const calls: string[] = [];
  const wrong = { ...user };
  t.mock.method(globalThis, "fetch", async (_input: RequestInfo | URL, init?: RequestInit) => {
    calls.push(init?.method ?? "GET");
    return Response.json(wrong);
  });
  wrong.id = randomUUID();
  await assert.rejects(updateSupabasePassword(account, password));
  wrong.id = user.id;
  wrong.email = "autre@auth.test";
  await assert.rejects(updateSupabasePassword(account, password));
  await assert.rejects(createSupabaseIdentity(account.email, password));
  assert.deepEqual(calls, ["GET", "GET", "POST"]);
});

test("l'import place son identifiant dans les métadonnées réservées à l'administration", async (t) => {
  const migrationId = randomUUID();
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    assert.equal(request.method, "POST");
    assert.equal(new URL(request.url).pathname, "/auth/v1/admin/users");
    assert.deepEqual(await request.json(), {
      email: user.email,
      password,
      email_confirm: true,
      app_metadata: { mikado_import: migrationId },
    });
    return Response.json(user);
  });
  assert.equal(await createSupabaseIdentity(user.email, password, migrationId), user.id);
});

test("Auth refuse une réponse incomplète et ne divulgue pas les détails des erreurs distantes", async (t) => {
  let outage = false;
  t.mock.method(globalThis, "fetch", async () => {
    if (outage) throw Error(`${password} ${process.env.SUPABASE_SECRET_KEY}`);
    return Response.json({ user });
  });
  await assert.rejects(verifySupabasePassword(account, password), /indisponible/);
  outage = true;
  await assert.rejects(verifySupabasePassword(account, password), {
    message: "Le service de connexion est momentanément indisponible.",
  });
});
