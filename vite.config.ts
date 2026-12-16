import { rapportDesign } from "./scripts/design-system/composants";
import { designClient } from "./scripts/design-system/client";
import tailwindcss from "@tailwindcss/vite";
import { reactRouter } from "@react-router/dev/vite";
import type { Plugin as PostcssPlugin } from "postcss";
import { defineConfig, type UserConfig } from "vite";
import { viteStaticCopy } from "vite-plugin-static-copy";
import tsconfigPaths from "vite-tsconfig-paths";
import { survolPointeur } from "./scripts/survol-pointeur";
import { stylesDessin } from "./scripts/styles-dessin";

// Une seule fonte pour tous les corps de texte et toutes les graisses de
// l'interface. Garder le nom utilisé par le thème et le texte de la planche.
const interVariable: PostcssPlugin = {
  postcssPlugin: "mikado-inter-variable",
  Once(root, { result }) {
    // Dans l'outil, une police arrivée tard ne doit pas faire passer le prix
    // sur une deuxième ligne, y compris au retour d'un éditeur de dessin.
    const outil = /[/\\]racine(?:-planche|-carnet)?\.css(?:\?|$)/.test(result.opts.from ?? "");
    root.walkAtRules("font-face", (face) => {
      face.walkDecls("font-family", (decl) => {
        if (!/^["']?Inter Variable["']?$/.test(decl.value)) return;
        decl.value = "Inter";
        if (outil) face.walkDecls("font-display", (display) => {
          display.value = "optional";
        });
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
    designClient(),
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
    postcss: { plugins: [interVariable, stylesDessin, survolPointeur()] },
  },
  build: {
    assetsInlineLimit: 0,
  },
}) satisfies UserConfig;
