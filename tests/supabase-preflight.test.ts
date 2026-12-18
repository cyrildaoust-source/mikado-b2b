import test from "node:test";
import type { PrismaClient } from "@prisma/client";
import { emptyQuote } from "../app/domain/quote";
import { accessCheck, checkRecovery, checkStoredFiles } from "../scripts/check-production";
import assert from "node:assert/strict";
import { authChecks, inspectPreview } from "../scripts/supabase-preflight";

test("en production, la table du journal ne peut manquer qu’avant sa première migration", async () => {
  const tables: string[] = [];
  function check(installed: boolean, attempted: boolean, pending = "") {
    tables.length = 0;
    const db = {
      $queryRaw: (_sql: TemplateStringsArray, table?: { sql: string }) => {
        if (!table) return [{ installed, attempted }];
        tables.push(table.sql);
        return [{ pending: table.sql === pending }];
      },
    } as unknown as PrismaClient;
    return checkStoredFiles(db);
  }
  await check(false, false);
  assert.ok(tables.includes('"MoodImage"'));
  assert.ok(!tables.includes('"MoodJournalPage"'));
  await assert.rejects(check(false, false, '"MoodImage"'));
  await assert.rejects(check(false, true));
  await assert.rejects(check(true, false, '"MoodJournalPage"'));
  await assert.rejects(check(true, true, '"MoodJournalPage"'));
  await check(true, true);
  assert.ok(tables.includes('"MoodJournalPage"'));
});

test("la préparation refuse les inscriptions publiques et les réponses incomplètes", async () => {
  const ready = (s?: Parameters<typeof authChecks>[0]) => Object.values(authChecks(s)).every(Boolean);
  const external = { email: true, anonymous_users: false };
  assert.ok(ready({ disable_signup: true, external }));
  assert.ok(!ready({ disable_signup: false, external }));
  assert.ok(!ready({ disable_signup: true, external: { email: true, anonymous_users: true } }));
  assert.ok(!ready({ disable_signup: true, external: { email: true } }));
  assert.ok(!ready({ disable_signup: true, external: { email: false, anonymous_users: false } }));
  assert.ok(!ready());
  if (process.env.VERCEL_ENV !== "preview") await assert.rejects(inspectPreview(true));
});

test("le diagnostic de récupération est limité au commit autorisé de main en production", () => {
  const sha = "1b".repeat(20);
  const production = { VERCEL: "1", VERCEL_ENV: "production", VERCEL_GIT_COMMIT_REF: "main", VERCEL_GIT_COMMIT_SHA: sha };
  assert.equal(accessCheck(production), false);
  const env = { ...production, MIKADO_ACCESS_CHECK: sha };
  assert.equal(accessCheck(env), true);
  for (const change of [
    { VERCEL_ENV: "preview" }, { VERCEL_GIT_COMMIT_REF: "autre" }, { VERCEL: "0" },
    { MIKADO_ACCESS_CHECK: "off" }, { VERCEL_GIT_COMMIT_SHA: "c".repeat(40) },
  ]) assert.equal(accessCheck({ ...env, ...change }), false);
});

test("le contrôle distingue session, authentification et propriété directe sans publier de données privées", async (t) => {
  const env = { ADMIN_EMAIL: "admin@example.org", SHOPIFY_SHOP: "test.myshopify.com", SESSION_SECRET: "x".repeat(32) };
  for (const [key, value] of Object.entries(env)) {
    const before = process.env[key];
    process.env[key] = value;
    t.after(() => { if (before === undefined) delete process.env[key]; else process.env[key] = before; });
  }
  const account = {
    id: 8, email: "shop@example.org", account: "shop", linked: true, requested: true, usable: false,
    session_opened: true, signed_in: false,
  };
  const quote = { ownerId: 8, status: "draft", state: JSON.stringify(emptyQuote()), _count: { revisions: 3 } };
  const tx = {
    $executeRaw: (sql: TemplateStringsArray) => assert.equal(sql.join(""), "SET TRANSACTION READ ONLY"),
    $queryRaw: () => [account],
    authThrottle: { findUnique: () => ({ lockedUntil: new Date(Date.now() + 60_000) }) },
    quote: { findMany: ({ where }: { where: { shop: string } }) => {
      assert.equal(where.shop, env.SHOPIFY_SHOP);
      return [
        { ...quote, number: "B", ownerId: 9 },
        { ...quote, number: "A" },
        { ...quote, number: "C", status: "archived", state: "invalide" },
      ];
    } },
  };
  const db = { $transaction: (read: (client: typeof tx) => unknown) => read(tx) } as unknown as PrismaClient;
  assert.deepEqual(await checkRecovery(db, ["A", "B", "C", "D"]), {
    accounts: [{
      account: "shop", linked: true, requested: true, usable: false,
      session_opened: true, signed_in: false, locked: true,
    }],
    quotes: [
      { owned: true, listed: true, readable: true, revisions: 3 },
      { owned: false, listed: true, readable: true, revisions: 3 },
      { owned: true, listed: false, readable: false, revisions: 3 },
      { owned: false, listed: false, readable: false, revisions: 0 },
    ],
  });
});
