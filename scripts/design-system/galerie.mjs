import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import { build } from "vite";

const output = await build({
  configFile: false,
  logLevel: "error",
  plugins: [tailwindcss()],
  resolve: { alias: { "~": resolve("app") } },
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  build: {
    write: false,
    cssCodeSplit: false,
    assetsInlineLimit: 10_000_000,
    rollupOptions: {
      input: resolve("scripts/design-system/galerie.tsx"),
      output: { format: "iife", inlineDynamicImports: true, name: "Mikado" },
    },
  },
});
const files = [output].flat().flatMap((o) => o.output);
const js = files.find((f) => f.type === "chunk" && f.isEntry).code;
const css = files
  .filter((f) => f.type === "asset" && f.fileName.endsWith(".css"))
  .map((f) => f.source)
  .join("\n");
if (!js || !css) throw new Error("Galerie incomplète");
const path = process.argv[2] || ".cache/composants.html";
await mkdir(dirname(path), { recursive: true });
await writeFile(
  path,
  '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Composants shadcn/ui · Mikado Pro</title><style>' +
    css +
    '</style></head><body><div id="root"></div><script>' +
    js.replace(/<\/script/gi, "<\\/script") +
    "</script></body></html>",
);
console.log(path);
