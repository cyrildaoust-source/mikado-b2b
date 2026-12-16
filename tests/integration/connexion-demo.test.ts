import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import db from "../../app/db.server";
import { startSession } from "../../app/services/auth.server";
import { context, requireAdmin } from "../../app/services/context.server";

test("la démo avec connexion reste réservée au compte architecte désigné", async (t) => {
  const env = { ...process.env };
  t.after(() => {
    process.env = env;
  });
  process.env.APP_DEMO_MODE = "true";
  process.env.SESSION_SECRET = randomBytes(32).toString("hex");
  const url = "http://localhost/app";
  const request = new Request(url);
  const compte = async (email: string) => {
    const user = await db.user.create({
      data: { email, name: "Test", passwordHash: "inactive" },
    });
    const response = await startSession(request, user.id, "/app");
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return new Request(url, { headers: { cookie } });
  };
  const authorized = "architecte-test@example.test";
  const other = "autre-test@example.test";
  process.env.APP_DEMO_LOGIN = authorized;
  process.env.APP_DEMO_AS = other;
  const forbidden = (e: unknown) => e instanceof Response && e.status === 403;
  await assert.rejects(
    () => context(request),
    (e: unknown) =>
      e instanceof Response &&
      e.status === 302 &&
      !!e.headers.get("Location")?.startsWith("/connexion"),
  );
  const wrongAccount = await compte(other);
  await assert.rejects(() => context(wrongAccount), forbidden);
  const session = await compte(authorized);
  const c = await context(session);
  assert.equal(c.demo, true);
  assert.equal(c.user?.email, authorized);
  assert.throws(() => requireAdmin(c), forbidden);
  await db.user.update({
    where: { email: authorized },
    data: { role: "admin" },
  });
  await assert.rejects(() => context(session), forbidden);
});
