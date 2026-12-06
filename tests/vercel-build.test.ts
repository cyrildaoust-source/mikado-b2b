import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, chmodSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Audit, constat 82 : le script de build Vercel, lancé avec un faux npx qui
// note les commandes. Aucune base, aucun réseau.
function run(env: Record<string, string>, failBuild = false) {
  const dir = mkdtempSync(join(tmpdir(), "vercel-build-"));
  const log = join(dir, "log");
  writeFileSync(
    join(dir, "npx"),
    `#!/usr/bin/env bash\necho "$* | $DATABASE_URL_UNPOOLED" >> "${log}"\n${failBuild ? `[ "$1" = "react-router" ] && exit 2\n` : ""}exit 0\n`,
  );
  chmodSync(join(dir, "npx"), 0o755);
  const r = spawnSync("bash", ["scripts/vercel-build.sh"], {
    env: { PATH: `${dir}:/usr/bin:/bin`, ...env },
    encoding: "utf8",
  });
  return { status: r.status, err: r.stderr, steps: existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : [] };
}

test("cible absente ou inconnue : refus, rien n'est lancé", () => {
  const cases: Record<string, string>[] = [{ DATABASE_URL: "postgres://prod" }, { VERCEL_ENV: "staging", DATABASE_URL: "postgres://prod" }];
  for (const env of cases) {
    const r = run(env);
    assert.equal(r.status, 1);
    assert.deepEqual(r.steps, []);
  }
});

test("préversion sans base PREVIEW ou sur la base de production : refus", () => {
  assert.equal(run({ VERCEL_ENV: "preview", DATABASE_URL: "postgres://prod" }).status, 1);
  const same = run({
    VERCEL_ENV: "preview",
    DATABASE_URL: "postgres://prod",
    PREVIEW_DATABASE_URL: "postgres://prod",
    PREVIEW_DATABASE_URL_UNPOOLED: "postgres://test",
  });
  assert.equal(same.status, 1);
  assert.match(same.err, /mal configurée|aussi la base/);
  assert.deepEqual(same.steps, []);
});

test("construction en échec : aucune migration", () => {
  const r = run({ VERCEL_ENV: "production", DATABASE_URL: "postgres://prod" }, true);
  assert.notEqual(r.status, 0);
  assert.ok(!r.steps.some((s) => s.startsWith("prisma migrate")));
});

test("production : construction puis migration ; préversion : base de test seulement", () => {
  const prod = run({ VERCEL_ENV: "production", DATABASE_URL: "postgres://prod" });
  assert.equal(prod.status, 0);
  assert.deepEqual(prod.steps.map((s) => s.split(" | ")[0]), ["prisma generate", "react-router build", "prisma migrate deploy"]);
  const prev = run({
    VERCEL_ENV: "preview",
    DATABASE_URL: "postgres://prod",
    PREVIEW_DATABASE_URL: "postgres://test",
    PREVIEW_DATABASE_URL_UNPOOLED: "postgres://test-direct",
  });
  assert.equal(prev.status, 0);
  assert.ok(prev.steps.every((s) => s.endsWith("| postgres://test-direct")));
  const dev = run({ VERCEL_ENV: "development", DATABASE_URL: "postgres://dev" });
  assert.equal(dev.status, 0);
  assert.ok(!dev.steps.some((s) => s.startsWith("prisma migrate")));
});
