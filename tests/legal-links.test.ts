import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { SALES_TERMS_URL } from "../app/domain/legal";

// Audit, constat 26 : une seule adresse des CGV, celle qui répond (.html),
// partout dans le portail, les messages et les PDF.
test("CGV : adresse unique en .html, aucune copie en dur ailleurs", () => {
  assert.match(SALES_TERMS_URL, /conditions-generales-de-vente\.html$/);
  const walk = (d: string): string[] =>
    readdirSync(d).flatMap((f) => {
      const p = join(d, f);
      return statSync(p).isDirectory() ? walk(p) : [p];
    });
  const offenders = walk("app")
    .filter((p) => /\.(ts|tsx)$/.test(p) && !p.endsWith("domain/legal.ts"))
    .filter((p) => readFileSync(p, "utf8").includes("conditions-generales-de-vente"));
  assert.deepEqual(offenders, []);
});
