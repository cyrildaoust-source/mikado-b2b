/**
 * Traduction (13/12/2026) : passe les textes français d'un composant par t()
 * et tx(), et ajoute `const { t, tx } = useT();` au composant qui les affiche.
 *
 *   npx tsx scripts/i18n-codemod.ts [--write] fichier.tsx…
 *
 * Sans --write : liste ce qui serait changé. Ne touche que le JSX : texte des
 * balises, attributs lisibles (title, aria-label, placeholder, alt, label…),
 * chaînes rendues dans {…}. Les textes construits ailleurs (messages d'erreur,
 * constantes) restent à reprendre à la main.
 */
import ts from "typescript";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, relative } from "node:path";

const ATTRS = new Set([
  "title",
  "aria-label",
  "placeholder",
  "alt",
  "label",
  "aide",
  "intro",
  "hint",
  "legend",
  "data-requis",
  "data-format",
  "description",
  "emptyLabel",
  "confirmLabel",
  "cancelLabel",
  "submitLabel",
  "helper",
  "caption",
  "heading",
  "subtitle",
  "message",
  "note",
  "lead",
  "empty",
]);
const LETTERS = /\p{L}{2,}/u;
/** Balises qui restent dans la phrase ; toute autre coupe la phrase en deux. */
const INLINE = new Set(["a", "Link", "strong", "b", "em", "i", "span", "small", "abbr", "time", "mark", "u", "sup", "sub", "q"]);

type Edit = { start: number; end: number; text: string };
type Need = { t: boolean; tx: boolean };

function applyEdits(src: string, base: number, edits: Edit[]) {
  let out = src;
  for (const e of [...edits].sort((a, b) => b.start - a.start))
    out = out.slice(0, e.start - base) + e.text + out.slice(e.end - base);
  return out;
}

function jsxText(raw: string) {
  // Règle du JSX : les blancs qui contiennent un retour à la ligne disparaissent
  // aux bords ; ailleurs, ils deviennent une espace.
  let s = raw;
  if (/^\s*\n/.test(s)) s = s.replace(/^\s+/, "");
  if (/\n\s*$/.test(s)) s = s.replace(/\s+$/, "");
  return s.replace(/\s*\n\s*/g, " ");
}

function q(s: string) {
  return JSON.stringify(s);
}

export function transform(file: string, src: string) {
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let edits: Edit[] = [];
  const needs = new Map<ts.Node, Need>();
  const orphans: string[] = [];
  const keys: string[] = [];

  const componentOf = (n: ts.Node): ts.FunctionLikeDeclaration | null => {
    for (let p: ts.Node | undefined = n.parent; p; p = p.parent) {
      if (ts.isFunctionDeclaration(p) || ts.isFunctionExpression(p) || ts.isArrowFunction(p)) {
        let name = "";
        if ((ts.isFunctionDeclaration(p) || ts.isFunctionExpression(p)) && p.name) name = p.name.text;
        else if (p.parent && ts.isVariableDeclaration(p.parent) && ts.isIdentifier(p.parent.name))
          name = p.parent.name.text;
        else if (ts.isFunctionDeclaration(p) && !p.name) name = "Default";
        if (/^[A-Z]/.test(name) || /^use[A-Z]/.test(name)) return p;
      }
    }
    return null;
  };
  const mark = (n: ts.Node, kind: "t" | "tx") => {
    const c = componentOf(n);
    if (!c) {
      const { line } = sf.getLineAndCharacterOfPosition(n.getStart());
      orphans.push(`${file}:${line + 1}`);
      return false;
    }
    const need = needs.get(c) ?? { t: false, tx: false };
    need[kind] = true;
    needs.set(c, need);
    return true;
  };
  const take = (start: number, end: number) => {
    const inner = edits.filter((e) => e.start >= start && e.end <= end);
    edits = edits.filter((e) => !(e.start >= start && e.end <= end));
    return applyEdits(src.slice(start, end), start, inner);
  };

  // Chaîne (ou gabarit) → appel t(...). Null si rien à traduire.
  const callFor = (e: ts.Expression): { text: string; key: string } | null => {
    if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) {
      if (!LETTERS.test(e.text)) return null;
      return { text: `t(${q(e.text)})`, key: e.text };
    }
    if (ts.isTemplateExpression(e)) {
      let tpl = e.head.text;
      const vars: string[] = [];
      const used = new Set<string>();
      e.templateSpans.forEach((sp, i) => {
        let name = ts.isIdentifier(sp.expression)
          ? sp.expression.text
          : ts.isPropertyAccessExpression(sp.expression)
            ? sp.expression.name.text
            : `v${i + 1}`;
        while (used.has(name)) name += "_";
        used.add(name);
        tpl += `{${name}}` + sp.literal.text;
        const exprText = take(sp.expression.getStart(), sp.expression.getEnd());
        vars.push(name === exprText ? name : `${name}: ${exprText}`);
      });
      if (!LETTERS.test(tpl.replace(/\{\w+\}/g, ""))) return null;
      return { text: `t(${q(tpl)}, { ${vars.join(", ")} })`, key: tpl };
    }
    return null;
  };
  // Expression rendue : chaînes des branches d'un ?: ou d'un && traduites.
  const wrapLeaves = (e: ts.Expression, host: ts.Node): boolean => {
    if (ts.isParenthesizedExpression(e)) return wrapLeaves(e.expression, host);
    if (ts.isConditionalExpression(e)) {
      const a = wrapLeaves(e.whenTrue, host);
      const b = wrapLeaves(e.whenFalse, host);
      return a || b;
    }
    if (
      ts.isBinaryExpression(e) &&
      [ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(
        e.operatorToken.kind,
      )
    )
      return wrapLeaves(e.right, host);
    const call = callFor(e);
    if (!call) return false;
    if (!mark(host, "t")) return false;
    const inner = take(e.getStart(), e.getEnd());
    void inner;
    edits.push({ start: e.getStart(), end: e.getEnd(), text: call.text });
    keys.push(call.key);
    return true;
  };

  const children = (node: ts.JsxElement | ts.JsxFragment) => {
    const kids = node.children.filter((c) => !(ts.isJsxText(c) && c.containsOnlyTriviaWhiteSpaces));
    // Suites coupées par les commentaires {/* */}.
    const runs: ts.JsxChild[][] = [[]];
    for (const c of kids) {
      const tag =
        ts.isJsxElement(c) ? c.openingElement.tagName.getText() : ts.isJsxSelfClosingElement(c) ? c.tagName.getText() : null;
      const breaks =
        (ts.isJsxExpression(c) && !c.expression) ||
        ts.isJsxFragment(c) ||
        (tag !== null && (!INLINE.has(tag) || ts.isJsxSelfClosingElement(c)));
      if (breaks) runs.push([]);
      else runs[runs.length - 1].push(c);
    }
    for (const run of runs) {
      if (!run.some((c) => ts.isJsxText(c) && LETTERS.test(c.text))) continue;
      let tpl = "";
      const vars: string[] = [];
      const used = new Set<string>();
      let n = 0;
      for (const c of run) {
        if (ts.isJsxText(c)) tpl += jsxText(c.text).replace(/[{}]/g, "");
        else if (
          ts.isJsxExpression(c) &&
          c.expression &&
          (ts.isStringLiteral(c.expression) || ts.isNoSubstitutionTemplateLiteral(c.expression)) &&
          !LETTERS.test(c.expression.text)
        )
          tpl += c.expression.text;
        else {
          const ex = ts.isJsxExpression(c) ? c.expression! : c;
          let name = ts.isIdentifier(ex)
            ? ex.text
            : ts.isPropertyAccessExpression(ex)
              ? ex.name.text
              : ts.isJsxElement(ex) || ts.isJsxSelfClosingElement(ex)
                ? "lien"
                : `v`;
          if (name === "lien" && ts.isJsxElement(ex)) {
            const tag = ex.openingElement.tagName.getText();
            name = tag === "a" || tag === "Link" ? "lien" : tag === "strong" || tag === "b" ? "gras" : tag === "em" ? "it" : "el";
          }
          if (name === "v" || used.has(name)) {
            n++;
            let k = `${name}${n}`;
            while (used.has(k)) k += "_";
            name = k;
          }
          used.add(name);
          tpl += `{${name}}`;
          const exprText = take(ex.getStart(), ex.getEnd());
          vars.push(name === exprText ? name : `${name}: ${exprText}`);
        }
      }
      // Bornes sans les blancs du bord : la mise en ligne du code reste.
      const first = run[0],
        last = run[run.length - 1];
      const start = ts.isJsxText(first)
        ? first.pos + (first.text.length - first.text.trimStart().length)
        : first.getStart();
      const end = ts.isJsxText(last)
        ? last.end - (last.text.length - last.text.trimEnd().length)
        : last.getEnd();
      const key = tpl.trim();
      if (!LETTERS.test(key.replace(/\{\w+\}/g, ""))) continue;
      // Espace sans retour à la ligne au bord (« <b>x</b> suite ») : gardée hors de l'appel.
      const lead = /^[ \t]+/.test(tpl) ? " " : "";
      const trail = /[ \t]+$/.test(tpl) ? " " : "";
      const call = vars.length ? `tx(${q(key)}, { ${vars.join(", ")} })` : `t(${q(key)})`;
      if (!mark(node, vars.length ? "tx" : "t")) continue;
      // Les autres modifications de la suite sont déjà reprises par take().
      edits = edits.filter((e) => !(e.start >= start && e.end <= end));
      edits.push({
        start,
        end,
        text: `${lead ? '{" "}' : ""}{${call}}${trail ? '{" "}' : ""}`,
      });
      keys.push(key);
    }
  };

  const visit = (node: ts.Node) => {
    ts.forEachChild(node, visit);
    if (ts.isJsxAttribute(node)) {
      const name = node.name.getText();
      if (!ATTRS.has(name) || !node.initializer) return;
      const init = node.initializer;
      if (ts.isStringLiteral(init)) {
        if (!LETTERS.test(init.text)) return;
        if (!mark(node, "t")) return;
        edits.push({ start: init.getStart(), end: init.getEnd(), text: `{t(${q(init.text)})}` });
        keys.push(init.text);
      } else if (ts.isJsxExpression(init) && init.expression) wrapLeaves(init.expression, node);
      return;
    }
    if (ts.isJsxExpression(node) && node.expression && node.parent && (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent))) {
      // Rendu seul dans la balise : {cond ? "a" : "b"}.
      const e = node.expression;
      if (ts.isStringLiteral(e) && !LETTERS.test(e.text)) return;
      // Constante de texte rendue seule ({SIGNUP_LEAD}) : t(SIGNUP_LEAD).
      if (ts.isIdentifier(e) && /^[A-Z][A-Z0-9_]+$/.test(e.text) && e.text !== "APP_NAME") {
        if (!mark(node, "t")) return;
        edits.push({ start: e.getStart(), end: e.getEnd(), text: `t(${e.text})` });
        keys.push(`=${e.text}`);
        return;
      }
      wrapLeaves(e, node);
      return;
    }
    if (ts.isJsxElement(node) || ts.isJsxFragment(node)) {
      if (ts.isJsxElement(node) && ["style", "script", "code", "pre", "kbd"].includes(node.openingElement.tagName.getText()))
        return;
      children(node);
    }
  };
  visit(sf);
  // Titre de l'onglet : meta n'a pas de contexte React, la langue vient de la racine.
  const META = /export const meta = \(\) => \[\{ title: pageTitle\(("(?:[^"\\]|\\.)*")\) \}\];/;
  const m = src.match(META);
  if (m) {
    const at = src.indexOf(m[0]);
    edits.push({
      start: at,
      end: at + m[0].length,
      text: `export const meta = ({ matches }: { matches: { id?: string; data?: unknown }[] }) => [\n  { title: pageTitle(translate(langOfMatches(matches), ${m[1]})) },\n];`,
    });
    keys.push(JSON.parse(m[1]));
  }
  if (!edits.length) return { out: src, keys, orphans, changed: false };

  // Hook en tête de chaque composant concerné.
  const declared = (fn: ts.Node, id: string) => {
    let found = false;
    const walk = (n: ts.Node) => {
      if (found) return;
      if (
        (ts.isVariableDeclaration(n) || ts.isParameter(n) || ts.isBindingElement(n)) &&
        ts.isIdentifier(n.name) &&
        n.name.text === id
      )
        found = true;
      if ((ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n)) && n.name?.text === id) found = true;
      ts.forEachChild(n, walk);
    };
    walk(fn);
    return found;
  };
  for (const [fn, need] of needs) {
    const f = fn as ts.FunctionLikeDeclaration;
    if (!f.body) continue;
    const names: string[] = [];
    const rename: Record<string, string> = {};
    for (const k of ["t", "tx"] as const) {
      if (!need[k]) continue;
      if (declared(f, k)) {
        rename[k] = k === "t" ? "tt" : "ttx";
        names.push(`${k}: ${rename[k]}`);
      } else names.push(k);
    }
    if (Object.keys(rename).length)
      for (const e of edits)
        if (e.start >= f.body.getStart() && e.end <= f.body.getEnd())
          e.text = e.text.replace(/\b(tx|t)\((?=["`])/g, (m, k: string) => `${rename[k] ?? k}(`);
    const hook = `const { ${names.join(", ")} } = useT();`;
    if (ts.isBlock(f.body)) {
      const at = f.body.getStart() + 1;
      edits.push({ start: at, end: at, text: `\n  ${hook}` });
    } else {
      const b = f.body;
      edits.push({ start: b.getStart(), end: b.getStart(), text: `{\n  ${hook}\n  return ` });
      edits.push({ start: b.getEnd(), end: b.getEnd(), text: `;\n}` });
    }
  }
  // Imports.
  const imports = sf.statements.filter(ts.isImportDeclaration);
  const lastImport = imports[imports.length - 1];
  const at = lastImport ? lastImport.getEnd() : 0;
  const spec = (to: string) => {
    const rel = relative(dirname(file), to).replace(/\\/g, "/");
    return rel.startsWith(".") ? rel : `./${rel}`;
  };
  if (needs.size && !/from "[./]+i18n\/react"/.test(src))
    edits.push({ start: at, end: at, text: `\nimport { useT } from "${spec("app/i18n/react")}";` });
  if (m && !/langOfMatches/.test(src.replace(m[0], "")))
    edits.push({ start: at, end: at, text: `\nimport { langOfMatches, translate } from "${spec("app/i18n/core")}";` });
  return { out: applyEdits(src, 0, edits), keys, orphans, changed: true };
}

if (process.argv[1]?.endsWith("i18n-codemod.ts")) {
  const write = process.argv.includes("--write");
  let total = 0;
  for (const f of process.argv.slice(2).filter((a) => !a.startsWith("--"))) {
    const src = readFileSync(f, "utf8");
    const r = transform(f, src);
    total += r.keys.length;
    console.log(`${f} : ${r.keys.length} textes${r.orphans.length ? `, hors composant : ${r.orphans.join(" ")}` : ""}`);
    if (write && r.changed) writeFileSync(f, r.out);
  }
  console.log(`Total : ${total}`);
}
