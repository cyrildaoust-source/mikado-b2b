import { rapportDesign } from "./scripts/design-system/composants";
import tailwindcss from "@tailwindcss/vite";
import { reactRouter } from "@react-router/dev/vite";
import type { Plugin as PostcssPlugin } from "postcss";
import { defineConfig, type UserConfig } from "vite";
import { viteStaticCopy } from "vite-plugin-static-copy";
import tsconfigPaths from "vite-tsconfig-paths";
import { survolPointeur } from "./scripts/survol-pointeur";

// Quand Inter arrive après le premier affichage, le prix peut passer sur
// deux lignes. Dans l'outil, garder alors la police de secours pour cette vue.
const policeStable: PostcssPlugin = {
  postcssPlugin: "mikado-police-stable",
  Once(root, { result }) {
    if (!/[/\\]racine\.css(?:\?|$)/.test(result.opts.from ?? "")) return;
    // Tailwind regroupe les imports dans racine.css avant PostCSS. Le
    // chemin source ne distingue donc plus Inter des autres polices.
    root.walkAtRules("font-face", (face) => {
      if (!face.nodes?.some((node) =>
        node.type === "decl" && node.prop === "font-family" && /^["']?Inter["']?$/i.test(node.value)
      )) return;
      face.walkDecls("font-display", (decl) => {
        decl.value = "optional";
      });
    });
  },
};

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
    hmr: process.env.APP_DEMO_MODE === "true" ? undefined : hmrConfig,
    fs: {
      allow: ["app", "node_modules"],
    },
  },
  plugins: [
    rapportDesign(),
    tailwindcss(),
    reactRouter(),
    tsconfigPaths(),
    // Même avec EXCALIDRAW_ASSET_PATH, Excalidraw 0.18 déclare un second
    // chemin sur esm.sh. Chaque police déclenche alors un rapport CSP.
    {
      name: "excalidraw-local-fonts",
      enforce: "pre",
      transform(code, id) {
        if (!id.includes("/@excalidraw/excalidraw/") || !code.includes("ASSETS_FALLBACK_URL")) return;
        return code.replace(
          /`https:\/\/esm\.sh\/\$\{[^\n]*?\}\/dist\/prod\/`/g,
          'new URL("/excalidraw/", window.location.origin).href',
        );
      },
    },
    viteStaticCopy({
      targets: [{ src: "node_modules/@excalidraw/excalidraw/dist/prod/fonts", dest: "excalidraw" }],
    }),
  ],
  css: {
    // Survols réservés à la souris : au doigt, ils restaient collés.
    postcss: { plugins: [policeStable, survolPointeur()] },
  },
  build: {
    assetsInlineLimit: 0,
  },
}) satisfies UserConfig;
