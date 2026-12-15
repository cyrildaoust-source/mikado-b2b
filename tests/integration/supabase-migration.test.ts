import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { Prisma, PrismaClient } from "@prisma/client";
import db from "../../app/db.server";
import { migrateIdentities } from "../../scripts/migrate-identities";

test("la reprise n’associe jamais un compte par son seul e-mail et conserve le bureau et les droits", async (t) => {
  const url = new URL(process.env.DATABASE_URL!);
  assert.match(url.searchParams.get("schema") ?? "", /^test_[a-f0-9]+$/);
  const schema = "test_import_" + randomUUID().replaceAll("-", "");
  url.searchParams.set("schema", schema);
  const identifier = Prisma.raw(schema);
  const target = new PrismaClient({ datasourceUrl: url.href });
  await db.$executeRaw`CREATE SCHEMA ${identifier}`;
  t.after(async () => {
    await target.$disconnect();
    await db.$executeRaw`DROP SCHEMA ${identifier} CASCADE`;
  });
  for (const table of ["User", "Invite", "PasswordReset"]) {
    const name = Prisma.raw('"' + table + '"');
    await db.$executeRaw`CREATE TABLE ${identifier}.${name} (LIKE ${name} INCLUDING ALL)`;
  }
  process.env.MIKADO_BACKEND = "supabase";
  process.env.SUPABASE_URL = "https://testproject.supabase.co";
  process.env.SUPABASE_SECRET_KEY = "sb_secret_test";
  process.env.SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test";
  const member = await target.user.create({ data: {
    name: "Test", email: "test@example.org", officeId: 31, canCommit: false, passwordHash: "local", sessionVersion: 4,
  } });
  const pending = await target.user.create({ data: { name: "Invitation", email: "invitation@example.org" } });
  const old = { tokenHash: "obsolete", userId: member.id, expiresAt: new Date(Date.now() + 60_000) };
  await target.passwordReset.create({ data: old });
  await target.invite.create({ data: old });
  const id = randomUUID();
  const identity = { id, confirmed: true, marker: "" };
  let created = 0;
  let interrupt = true;
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    assert.equal(request.url, "https://testproject.supabase.co/auth/v1/admin/users");
    const body = await request.json();
    assert.equal(body.email, member.email);
    assert.equal(body.email_confirm, true);
    assert.ok(body.password.length > 40);
    identity.marker = body.app_metadata.mikado_import;
    created++;
    return Response.json({ id, email: member.email });
  });
  const lookup = async (email: string) => {
    assert.equal(email, member.email);
    if (!created) return [];
    if (interrupt) throw Error("Interruption simulée");
    return [identity];
  };
  await assert.rejects(migrateIdentities(target, false, lookup));
  await assert.rejects(migrateIdentities(target, true, async () => [identity]));
  assert.equal(created, 0);
  await assert.rejects(migrateIdentities(target, true, lookup), /Interruption/);
  assert.equal((await target.user.findUniqueOrThrow({ where: { id: member.id } })).passwordHash, "local");
  interrupt = false;
  assert.deepEqual(await migrateIdentities(target, true, lookup), { migrated: 1, verified: 1 });
  assert.deepEqual(await migrateIdentities(target, true, lookup), { migrated: 0, verified: 1 });
  assert.deepEqual(await migrateIdentities(target, false, lookup), { migrated: 0, verified: 1 });
  assert.equal(created, 1);
  assert.deepEqual(await target.user.findUniqueOrThrow({ where: { id: member.id } }),
    { ...member, supabaseId: id, passwordHash: null, sessionVersion: 5 });
  assert.deepEqual(await target.user.findUniqueOrThrow({ where: { id: pending.id } }), pending);
  assert.equal(await target.invite.count({ where: { usedAt: null } }), 0);
  assert.equal(await target.passwordReset.count({ where: { usedAt: null } }), 0);
  identity.id = randomUUID();
  await assert.rejects(migrateIdentities(target, false, lookup));
});
