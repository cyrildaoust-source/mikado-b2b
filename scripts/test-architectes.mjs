// Après npm run build, TEST_DATABASE_URL doit viser un Postgres local.
// Un schéma jetable par parcours permet de tester les écritures et les retours.
import { spawn, execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { readdirSync } from "node:fs";
import { setTimeout as pause } from "node:timers/promises";
import { chromium } from "playwright";

if (!process.env.TEST_DATABASE_URL) throw Error("Définissez TEST_DATABASE_URL sur un Postgres local.");
const url = new URL(process.env.TEST_DATABASE_URL);
if (!["localhost", "127.0.0.1", "postgres"].includes(url.hostname) || process.env.VERCEL_ENV)
  throw Error("Le contrôle architecte nécessite un Postgres local.");
const port = Number(process.env.CONTROLE_PORT_PARCOURS || 3098);
const base = `http://localhost:${port}`;
const tests = readdirSync("scripts/parcours-architectes")
  .filter((name) => name.endsWith(".mjs") && name !== "ouvrir.mjs" && name.includes(process.argv[2] || ""));
if (!tests.length) throw Error("Aucun parcours sélectionné.");
const browser = await chromium.launch();

async function verifier(name) {
  const schema = "parcours_" + randomBytes(8).toString("hex");
  url.searchParams.set("schema", schema);
  const env = {
    ...process.env, DATABASE_URL: url.href, DATABASE_URL_UNPOOLED: url.href, TEST_DATABASE_URL: url.href,
    RESEND_API_KEY: "", SMTP_URL: "",
    MIKADO_BACKEND: "postgres", APP_DEMO_MODE: "true", APP_DEMO_CATALOGUE: "reel", APP_MODE: "standalone",
    // Tester le focus du volet et le tri du catalogue sur plusieurs pages.
    ...(["clavier.mjs", "tri-catalogue.mjs", "inspirations-galerie.mjs"].includes(name) && { CATALOG_PAGE_SIZE: "8" }),
    ARCHITECT_SAMPLES: String(name === "echantillons.mjs"),
    APP_DEMO_AS: name === "essai-client.mjs" ? "shop@mikadodeco.be" : "demo-long@local", NODE_ENV: "development", SHOPIFY_APP_URL: base,
    SHOPIFY_API_KEY: "local-preview", SHOPIFY_API_SECRET: "local-preview",
    SESSION_SECRET: randomBytes(32).toString("hex"), PORT: String(port), HOST: "127.0.0.1",
  };
  const exec = (bin, args, input) => execFileSync("node_modules/.bin/" + bin, args, { env, input });
  const test = await import("./parcours-architectes/" + name);
  let serveur;
  try {
    exec("prisma", ["migrate", "deploy"]);
    exec("tsx", ["scripts/demo-donnees-longues.ts", "--email", env.APP_DEMO_AS]);
    serveur = spawn("node_modules/.bin/react-router-serve", ["./build/server/index.js"], {
      env, stdio: "ignore",
    });
    for (let i = 0; i < 80; i++) {
      if (serveur.exitCode !== null) throw Error("Démarrage du serveur impossible");
      if (await fetch(base + "/app", { redirect: "manual" }).then((res) => res.ok).catch(() => false)) break;
      await pause(150);
      if (i === 79) throw Error("Démo indisponible");
    }
    await test.default(browser, base);
    console.log("✓", name);
  } finally {
    await Promise.all(browser.contexts().map((context) => context.close()));
    if (serveur && serveur.exitCode === null && serveur.kill()) await once(serveur, "exit");
    exec("prisma", ["db", "execute", "--stdin", "--url", url.href], `DROP SCHEMA IF EXISTS "${schema}" CASCADE;`);
  }
}
try {
  for (const name of tests) {
    try {
      await verifier(name);
    } catch (e) {
      console.error("✗", name, e.message);
      process.exitCode = 1;
    }
  }
} finally {
  await browser.close();
}
