/**
 * Lecture des clés de traduction dans le code (13/12/2026) : chaque texte
 * passé en dur à t(), tx(), tr() ou translate(langue, …). Sert au test qui
 * refuse une clé sans traduction ou une traduction sans usage, et au script
 * qui liste les manquantes.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { INDIRECT_KEYS } from "./indirect";

const CALL = /(?<![\w.])(?:tt?|tt?x|tr|translate\(\s*[\w.?"()]+\s*,)\(?\s*"((?:[^"\\\n]|\\.)*)"/g;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return f === "i18n" ? [] : files(p);
    return /\.(ts|tsx)$/.test(f) ? [p] : [];
  });
}

/** Toutes les clés : celles lues dans le code et les clés indirectes. */
export function codeKeys(root = "app"): Map<string, string> {
  const out = new Map<string, string>();
  for (const f of files(root)) {
    const src = readFileSync(f, "utf8");
    for (const m of src.matchAll(CALL)) {
      // Seuls t(…, tx(…, tt(…, ttx(…, tr(…, translate(x, … : le motif accepte « t "… »
      // sans parenthèse, on la vérifie ici.
      const head = m[0].slice(0, m[0].indexOf('"'));
      if (!/\(\s*$|,\s*$/.test(head)) continue;
      // SAFETY: une chaîne JSON entre guillemets se lit toujours en chaîne.
      const key = JSON.parse(`"${m[1]}"`) as string;
      if (!out.has(key)) out.set(key, f);
    }
  }
  for (const k of INDIRECT_KEYS) if (!out.has(k)) out.set(k, "app/i18n/indirect.ts");
  return out;
}

/** Chaînes entre "…", '…' et `…` (sans ${}) : un motif par sorte, pour qu'une apostrophe n'en avale pas une autre. */
const LITERALS = [
  /"((?:[^"\\\n]|\\.)*)"/g,
  /'((?:[^'\\\n]|\\.)*)'/g,
  /`((?:[^`\\$]|\\.|\$(?!\{))*)`/g,
];

/**
 * Clés d'un dictionnaire que plus rien n'utilise (15/12/2026). Une clé sert si
 * le code la passe en dur à t(), si elle est dans INDIRECT_KEYS, ou si elle
 * figure telle quelle dans une chaîne du code : libellé en constante
 * (LIBELLES, listes de statuts), message renvoyé par le serveur puis passé à
 * t(message). Une clé construite morceau par morceau n'est pas reconnue :
 * l'écrire en entier, ou l'ajouter à INDIRECT_KEYS.
 */
export function unusedKeys(dict: Record<string, string>, root = "app"): string[] {
  const used = new Set(codeKeys(root).keys());
  for (const f of sourceFiles(root)) {
    const src = readFileSync(f, "utf8");
    for (const [i, re] of LITERALS.entries())
      for (const m of src.matchAll(re)) {
        if (i > 0) used.add(m[1]);
        else
          try {
            // SAFETY: une chaîne JSON entre guillemets se lit toujours en chaîne.
            used.add(JSON.parse(`"${m[1]}"`) as string);
          } catch {
            used.add(m[1]);
          }
      }
  }
  return Object.keys(dict).filter((k) => !used.has(k));
}

/** Fichiers du code, dictionnaires exclus. */
function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return sourceFiles(p);
    return /\.(ts|tsx)$/.test(f) && !/^(nl|en)\.ts$/.test(f) ? [p] : [];
  });
}
