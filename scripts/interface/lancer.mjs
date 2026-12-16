import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:net";
import { spawn, spawnSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { interactions } from "./interactions.mjs";
import { evaluate } from "./evaluer.mjs";

const base = new URL(process.env.TEST_DATABASE_URL || process.env.DATABASE_URL || "file:///");

if (
  !["postgresql:", "postgres:"].includes(base.protocol) ||
  !["127.0.0.1", "localhost"].includes(base.hostname) ||
  base.search ||
  base.hash
) {
  throw Error("Fournissez TEST_DATABASE_URL vers PostgreSQL local, sans paramètres.");
}

const schema = "interface_" + randomBytes(10).toString("hex");
const db = new URL(base);

db.searchParams.set("schema", schema);

const env = {
  ...process.env,
  DATABASE_URL: db.href,
  DATABASE_URL_UNPOOLED: db.href,
  MIKADO_BACKEND: "postgres",
  VERCEL_ENV: "",
  NODE_ENV: "development",
  APP_MODE: "standalone",
  APP_DEMO_MODE: "true",
  APP_DEMO_CATALOGUE: "reel",
  SHOPIFY_APP_URL: "http://127.0.0.1",
  SHOPIFY_API_KEY: "local-preview",
  SHOPIFY_API_SECRET: "local-preview",
  SESSION_SECRET: randomBytes(32).toString("hex"),
  HOST: "127.0.0.1",
};

const servers = [];

function run(args, input) {
  const cmd = spawnSync(process.execPath, args, {
    env,
    input,
    stdio: [input ? "pipe" : "ignore", "ignore", "inherit"],
  });

  if (cmd.status !== 0) throw cmd.error || Error("Échec " + args[0]);
}

async function start(email) {
  const socket = createServer().listen(0, env.HOST);
  await once(socket, "listening");
  const { port } = socket.address();
  socket.close();
  await once(socket, "close");
  const url = `http://${env.HOST}:${port}`;

  const child = spawn(
    process.execPath,
    ["node_modules/@react-router/serve/dist/cli.js", "./build/server/index.js"],
    {
      env: { ...env, PORT: String(port), SHOPIFY_APP_URL: url, APP_DEMO_AS: email },
      stdio: ["ignore", "ignore", "inherit"],
    },
  );

  servers.push(child);

  for (let i = 0; i < 80 && child.exitCode === null; i++) {
    const res = await fetch(url + "/app", { signal: AbortSignal.timeout(3000) }).catch(() => null);

    if (res?.ok) return url;
    await delay(250);
  }

  throw Error("Serveur de démo indisponible pour " + email);
}

const prisma = "node_modules/prisma/build/index.js";

try {
  console.log("Préparation des comptes et des projets de test");
  run([prisma, "migrate", "deploy"]);
  run(["--import", "tsx", "scripts/demo-donnees-longues.ts"]);
  run(["--import", "tsx", "scripts/interface/fixtures.ts"]);

  if (!process.argv.includes("--built")) {
    console.log("Construction de Mikado Pro");
    run(["node_modules/@react-router/dev/bin.js", "build"]);
  }

  const urls = { architecte: await start("demo-long@local"), admin: await start("admin@local") };
  if (!process.argv.includes("--interactions-only")) await evaluate(urls);
  run(["--import", "tsx", "scripts/interface/volume.ts"]);
  await interactions(urls);
} finally {
  for (const child of servers) child.kill();
  run([prisma, "db", "execute", "--stdin", "--url", base.href], `DROP SCHEMA IF EXISTS "${schema}" CASCADE;`);
}
