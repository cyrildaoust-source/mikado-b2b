import { reactRouter } from "@react-router/dev/vite";
import { defineConfig, type Plugin, type UserConfig } from "vite";
import tsconfigPaths from "vite-tsconfig-paths";
import { fileURLToPath } from "node:url";
import { survolPointeur } from "./scripts/survol-pointeur";

/**
 * Traductions (14/12/2026) : le navigateur reçoit des dictionnaires vides,
 * remplis à la demande pour la langue de l'écran ; le serveur garde les deux,
 * chargés d'emblée. Voir app/i18n/dictionaries.browser.ts.
 */
const browserDictionaries = fileURLToPath(new URL("./app/i18n/dictionaries.browser.ts", import.meta.url));
function dictionariesForBrowser(): Plugin {
  return {
    name: "mikado-dictionaries-browser",
    enforce: "pre",
    resolveId(source, importer, options) {
      if (options?.ssr || source !== "./dictionaries") return null;
      if (!importer?.replace(/\\/g, "/").includes("/app/i18n/")) return null;
      return browserDictionaries;
    },
  };
}

// Related: https://github.com/remix-run/remix/issues/2835#issuecomment-1144102176
// Replace the HOST env var with SHOPIFY_APP_URL so that it doesn't break the Vite server.
// The CLI will eventually stop passing in HOST,
// so we can remove this workaround after the next major release.
if (
  process.env.HOST &&
  (!process.env.SHOPIFY_APP_URL ||
    process.env.SHOPIFY_APP_URL === process.env.HOST)
) {
  process.env.SHOPIFY_APP_URL = process.env.HOST;
  delete process.env.HOST;
}

const host = new URL(process.env.SHOPIFY_APP_URL || "http://localhost")
  .hostname;

let hmrConfig;
if (host === "localhost") {
  hmrConfig = {
    protocol: "ws",
    host: "localhost",
    port: 64999,
    clientPort: 64999,
  };
} else {
  hmrConfig = {
    protocol: "wss",
    host: host,
    port: parseInt(process.env.FRONTEND_PORT!) || 8002,
    clientPort: 443,
  };
}

export default defineConfig({
  server: {
    allowedHosts: [host],
    cors: {
      preflightContinue: true,
    },
    port: Number(process.env.PORT || 3000),
    hmr: process.env.APP_DEMO_MODE === "true" ? {protocol:"ws",host:"127.0.0.1"} : hmrConfig,
    fs: {
      // See https://vitejs.dev/config/server-options.html#server-fs-allow for more information
      allow: ["app", "node_modules"],
    },
  },
  plugins: [
    dictionariesForBrowser(),
    reactRouter(),
    tsconfigPaths(),
  ],
  css: {
    // Survols réservés à la souris : au doigt, ils restaient collés.
    postcss: { plugins: [survolPointeur()] },
  },
  build: {
    assetsInlineLimit: 0,
  },
  optimizeDeps: {
    include: ["@shopify/app-bridge-react"],
  },
}) satisfies UserConfig;
