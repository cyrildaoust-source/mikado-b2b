import { test } from "node:test";
import assert from "node:assert/strict";
import { isUnreachable, retryOnceIfUnreachable, withWakeTimeout } from "../app/db.server";

test("le réveil de la base a 20 secondes, sauf délai déjà fixé", () => {
  assert.equal(withWakeTimeout("postgres://h/db"), "postgres://h/db?connect_timeout=20");
  assert.equal(
    withWakeTimeout("postgres://h/db?sslmode=require"),
    "postgres://h/db?sslmode=require&connect_timeout=20",
  );
  assert.equal(withWakeTimeout("postgres://h/db?connect_timeout=30"), "postgres://h/db?connect_timeout=30");
  assert.equal(withWakeTimeout(undefined), undefined);
});

test("une base injoignable se retente une fois, puis la requête passe", async () => {
  let calls = 0;
  const out = await retryOnceIfUnreachable(async () => {
    calls++;
    if (calls === 1) {
      const e = new Error("Can't reach database server at `x:5432`");
      e.name = "PrismaClientInitializationError";
      throw e;
    }
    return "ok";
  }, 0);
  assert.equal(out, "ok");
  assert.equal(calls, 2);
});

test("une autre erreur ne se rejoue pas", async () => {
  let calls = 0;
  await assert.rejects(
    retryOnceIfUnreachable(async () => {
      calls++;
      throw Object.assign(new Error("Unique constraint failed"), { code: "P2002" });
    }, 0),
  );
  assert.equal(calls, 1);
  assert.equal(isUnreachable(Object.assign(new Error("x"), { code: "P1001" })), true);
  assert.equal(isUnreachable(Object.assign(new Error("Connection terminated"), { code: "P1017" })), false);
});
