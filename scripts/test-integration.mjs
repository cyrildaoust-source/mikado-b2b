// Tests d'intégration sur une base Postgres jetable : un schéma neuf par exécution,
// supprimé à la fin. TEST_DATABASE_URL pointe vers une base de test, jamais la production.
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";

const base = process.env.TEST_DATABASE_URL;
if (!base) {
  console.error(
    "Définissez TEST_DATABASE_URL (ex. postgresql://postgres:postgres@127.0.0.1:5432/mikado_test).",
  );
  process.exit(1);
}
const schema = `test_${randomBytes(4).toString("hex")}`;
const url = new URL(base);
url.searchParams.set("schema", schema);
const env = {
  ...process.env,
  DATABASE_URL: url.toString(),
  DATABASE_URL_UNPOOLED: url.toString(),
};
const run = (args) =>
  spawnSync(process.execPath, args, { env, stdio: "inherit" }).status;
try {
  for (const args of [
    ["node_modules/prisma/build/index.js", "migrate", "deploy"],
    [
      "--import",
      "tsx",
      "--test",
      "--test-concurrency=1",
      "tests/integration/persistence.test.ts",
      "tests/integration/pro-access.test.ts",
      "tests/integration/share.test.ts",
      "tests/integration/decision.test.ts",
      "tests/integration/login-throttle.test.ts",
      "tests/integration/referral.test.ts",
      "tests/integration/referral-credit.test.ts",
      "tests/integration/purge.test.ts",
      "tests/integration/orders.test.ts",
      "tests/integration/activity.test.ts",
      "tests/integration/office.test.ts",
      "tests/integration/admin-owner.test.ts",
      "tests/integration/firm-lock.test.ts",
      "tests/integration/password-reset.test.ts",
      "tests/integration/invite-revocation.test.ts",
      "tests/integration/referral-privacy.test.ts",
      "tests/integration/price-source.test.ts",
      "tests/integration/archive-paid.test.ts",
      "tests/integration/catalog-product.test.ts",
      "tests/integration/jobs.test.ts",
      "tests/integration/favorites.test.ts",
      "tests/integration/sessions.test.ts",
      "tests/integration/signup-neutral.test.ts",
      "tests/integration/retention.test.ts",
      "tests/integration/office-rights.test.ts",
      "tests/integration/project-export.test.ts",
  "tests/integration/outbox.test.ts",
  "tests/integration/reminders.test.ts",
      "tests/integration/reset.test.ts",
    ],
  ]) {
    const status = run(args);
    if (status !== 0) {
      process.exitCode = status || 1;
      break;
    }
  }
} finally {
  const drop = spawnSync(
    process.execPath,
    ["node_modules/prisma/build/index.js", "db", "execute", "--stdin", "--url", base],
    { input: `DROP SCHEMA IF EXISTS "${schema}" CASCADE;`, env },
  );
  if (drop.status !== 0) console.error(`Schéma ${schema} à supprimer à la main.`);
}
