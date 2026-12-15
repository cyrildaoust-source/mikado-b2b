import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/** Fichiers du dépôt sous `dir` dont le nom correspond, avec leur texte. */
export function fichiers(dir: string, ext: RegExp): { path: string; text: string }[] {
  const walk = (d: string): string[] =>
    readdirSync(d).flatMap((f) => {
      const p = join(d, f);
      return statSync(p).isDirectory() ? walk(p) : [p];
    });
  return walk(dir)
    .filter((p) => ext.test(p))
    .map((path) => ({ path, text: readFileSync(path, "utf8") }));
}
