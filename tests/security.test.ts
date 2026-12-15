import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { isLocked, nextThrottle, THROTTLE } from "../app/services/auth.server";
import {
  bearerOk,
  requireInternal,
} from "../app/services/internal.server";

test("cinq échecs sur un e-mail verrouillent la connexion un quart d'heure", () => {
  const t0 = new Date("2026-11-27T10:00:00Z");
  let t: ReturnType<typeof nextThrottle> | null = null;
  for (let i = 1; i < THROTTLE.perEmail; i++) {
    t = nextThrottle(t, THROTTLE.perEmail, new Date(t0.getTime() + i * 1000));
    assert.equal(isLocked(t, t0), false, `essai ${i}`);
  }
  t = nextThrottle(t, THROTTLE.perEmail, new Date(t0.getTime() + 10_000));
  assert.equal(isLocked(t, new Date(t0.getTime() + 11_000)), true);
  assert.equal(
    isLocked(t, new Date(t0.getTime() + 10_000 + THROTTLE.lockMs + 1)),
    false,
  );
});

test("hors de la fenêtre, le compteur repart de un", () => {
  const t0 = new Date("2026-11-27T10:00:00Z");
  const a = nextThrottle(null, 5, t0);
  const b = nextThrottle(
    { ...a, failures: 4 },
    5,
    new Date(t0.getTime() + THROTTLE.windowMs + 1),
  );
  assert.equal(b.failures, 1);
  assert.equal(isLocked(b, b.windowStart), false);
});

const req = (auth?: string) =>
  new Request("https://pro.example/internal/decisions", {
    headers: auth ? { authorization: auth } : {},
  });

test("tâches planifiées : jeton exact exigé, jeton court refusé", () => {
  const secret = "x".repeat(40);
  assert.equal(bearerOk(req(`Bearer ${secret}`), secret), true);
  assert.equal(bearerOk(req(`Bearer ${secret}y`), secret), false);
  assert.equal(bearerOk(req(), secret), false);
  assert.equal(bearerOk(req("Bearer court"), "court"), false);
});

test("bibliothèque : jeton exact exigé, sinon 404", async () => {
  const secret = "x".repeat(40);
  const before = process.env.INTERNAL_TOKEN;
  process.env.INTERNAL_TOKEN = secret;
  try {
    await requireInternal(req(`Bearer ${secret}`));
    delete process.env.INTERNAL_TOKEN;
    // Requête venue d'un autre site : la session admin ne compte pas.
    const crossSite = new Request("https://pro.example/internal/bibliotheque", {
      headers: { authorization: `Bearer ${secret}`, "sec-fetch-site": "cross-site" },
    });
    await assert.rejects(
      () => requireInternal(crossSite),
      (cause: unknown) => cause instanceof Response && cause.status === 404,
    );
  } finally {
    if (before === undefined) delete process.env.INTERNAL_TOKEN;
    else process.env.INTERNAL_TOKEN = before;
  }
});

test("la route /internal/bibliotheque passe par requireInternal", () => {
  const src = readFileSync("app/routes/internal.bibliotheque.ts", "utf8");
  assert.match(src, /await requireInternal\(request\);/);
});

test("une réponse privée n'est jamais confiée au cache partagé du CDN", () => {
  for (const e of readdirSync("app/routes", { withFileTypes: true })) {
    if (!e.isFile() || !/\.tsx?$/.test(e.name)) continue;
    const name = e.name;
    const src = readFileSync(`app/routes/${name}`, "utf8");
    if (/"Cache-Control":\s*"private/.test(src))
      assert.doesNotMatch(src, /CDN-Cache-Control/, name);
  }
});

test("un compte externe ne lit jamais les clients Shopify", async () => {
  const { isExternal } = await import("../app/services/context.server");
  const base = { shop: "s", admin: null, demo: false, actor: null };
  const u = (role: string) =>
    // SAFETY: fixture partielle : le test n'exerce que ces champs.
    ({ ...base, user: { id: 1, email: "a@b.be", name: "A", role } }) as never;
  assert.equal(isExternal(u("architect")), true);
  assert.equal(isExternal(u("autre")), true);
  assert.equal(isExternal(u("admin")), false);
  // SAFETY: fixture partielle : le test n'exerce que ces champs.
  assert.equal(isExternal({ ...base, user: null } as never), false);

  const catalog = readFileSync("app/routes/app.catalog.tsx", "utf8");
  assert.match(catalog, /"customers" && isExternal\(c\)\)/);
  const quote = readFileSync("app/routes/app.quotes.$id.tsx", "utf8");
  assert.match(quote, /customerId: null/);
  assert.doesNotMatch(quote, /role === "architect" \? lockPrices/);
});
