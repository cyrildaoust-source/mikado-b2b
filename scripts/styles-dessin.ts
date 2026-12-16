import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { transform, type Selector } from "lightningcss";
import type { Plugin, Root } from "postcss";
import ts from "typescript";
import { JETONS, MESURES, OPACITES, choixMesure } from "../app/domain/regles";
import { JETONS as defaults } from "../app/design/jetons";
import { collectClasses } from "./design-system/client";
import { RACINE } from "./design-system/jetons.mjs";

// Suivre aussi les dialogues chargés à la demande. Les variantes des boutons
// et les états des menus doivent déjà être présents hors ligne.
function editorClasses(editor: string) {
  const files = new Set<string>();
  const tokens = new Set<string>();
  const variables = new Set<string>();
  const visit = (path: string) => {
    if (files.has(path)) return;
    files.add(path);
    const code = readFileSync(path, "utf8");
    collectClasses(ts.createSourceFile(path, code, ts.ScriptTarget.Latest), tokens);
    if (!path.endsWith("jetons.ts")) {
      for (const match of code.matchAll(/var\(\s*(--[\w-]+)/g)) variables.add(match[1]);
    }
    for (const { fileName } of ts.preProcessFile(code).importedFiles) {
      if ((!fileName.startsWith(".") && !fileName.startsWith("~/")) || fileName.endsWith(".server")) continue;
      const base = fileName.startsWith("~/") ? resolve(RACINE, "app", fileName.slice(2)) : resolve(dirname(path), fileName);
      const file = [".ts", ".tsx", "/index.tsx", "/index.ts"].map((ext) => base + ext).find(existsSync);
      if (file) visit(file);
    }
  };
  const route = editor === "planche" ? "app.quotes.$id_.moodboard" : "app.carnets.$id";
  for (const entry of ["root", "routes/app", "routes/" + route])
    visit(resolve(RACINE, "app", entry + ".tsx"));
  return { tokens, variables };
}

// Une constante déclarée une seule fois peut être écrite directement dans
// la feuille. Garder les variables du thème, les choix de /mark, les valeurs
// lues par les composants et les redéfinitions (tactile, media queries).
export function simplifyTokens(root: Root, used: Set<string>) {
  const live = new Set([
    ...JETONS.map((j) => j.variable),
    ...MESURES.map((m) => "--" + m.cle),
  ]);
  for (const m of MESURES) for (const choice of choixMesure(m)) used.add(choice.variable);
  for (const o of OPACITES) used.add(o.variable);
  const values = new Map<string, string>();
  root.walkDecls(/^--/, (decl) => {
    if (values.has(decl.prop) || decl.parent?.type !== "rule" || decl.parent.selector !== ":root") {
      live.add(decl.prop);
    } else if (Object.hasOwn(defaults, decl.prop) && !decl.value.includes("var(")) {
      values.set(decl.prop, decl.value);
    }
  });
  for (const key of live) values.delete(key);
  root.walkDecls((decl) => {
    decl.value = decl.value.replace(/var\((--[\w-]+)\)/g, (original, key) => values.get(key) ?? original);
    for (const match of decl.value.matchAll(/var\(\s*(--[\w-]+)/g)) used.add(match[1]);
  });
  root.walkDecls(/^--/, (decl) => {
    if (values.has(decl.prop) && !used.has(decl.prop)) decl.remove();
  });
}

// La négation, les sélecteurs inconnus et les classes composées à l'exécution
// restent en place. Ne retirer que les règles qui ne peuvent pas correspondre.
export function editorSelector(classes: Set<string>) {
  const possible = (selector: Selector): boolean => selector.every((part) => {
    if (part.type === "class")
      return classes.has(part.name) || /^(?:nav-|mood-|tag-|tool-|paper-|lucide|radix-|sonner-|menus-places$)/.test(part.name);
    if (part.type === "pseudo-class" && (part.kind === "has" || part.kind === "where" || part.kind === "is"))
      return part.selectors.some(possible);
    return true;
  });
  return (selector: string) => {
    let keep = true;
    transform({
      filename: "dessin.css",
      code: Buffer.from(selector + "{}"),
      errorRecovery: true,
      visitor: { Rule: { style(rule) {
        keep = rule.value.selectors.some(possible);
      } } },
    });
    return keep;
  };
}

export const stylesDessin: Plugin = {
  postcssPlugin: "mikado-styles-dessin",
  Once(root, { result }) {
    const editor = result.opts.from?.match(/[/\\]racine-(planche|carnet)\.css(?:\?|$)/)?.[1];
    if (!editor) return;
    const { tokens, variables } = editorClasses(editor);
    const keep = editorSelector(tokens);
    root.walkRules((rule) => {
      if (!keep(rule.selector)) rule.remove();
    });
    simplifyTokens(root, variables);
  },
};
