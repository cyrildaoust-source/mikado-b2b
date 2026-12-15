import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;

const LAYOUT =
  /^(display|grid-template-columns|grid-template-rows|grid-template-areas|grid-column|grid-row|position|inset|top|left|right|bottom|width|max-width|min-width|float|flex-direction|flex-wrap|order|columns)$/;

function walk(dir, ext, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, ext, out);
    else if (ext.some((e) => p.endsWith(e))) out.push(p);
  }
  return out;
}

export function cssRules(text) {
  const src = text.replace(/\/\*[\s\S]*?\*\//g, "");
  const rules = [];
  let i = 0;
  const stack = [];
  let start = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === "{") {
      const head = src.slice(start, i).trim();
      stack.push(head);
      if (!head.startsWith("@")) {
        const end = src.indexOf("}", i);
        rules.push([head, src.slice(i + 1, end)]);
        stack.pop();
        i = end + 1;
        start = i;
        continue;
      }
      start = i + 1;
    } else if (c === "}") {
      stack.pop();
      start = i + 1;
    } else if (c === ";" && stack.length === 0) {
      start = i + 1;
    }
    i++;
  }
  return rules;
}

export function bareLayoutClasses(text) {
  const found = new Map();
  for (const [sel, body] of cssRules(text)) {
    const props = [...body.matchAll(/([a-z-]+)\s*:/g)].flatMap((m) => (LAYOUT.test(m[1]) ? [m[1]] : []));
    if (!props.length) continue;
    for (const s of sel.split(",")) {
      const m = s.trim().match(/^\.([a-zA-Z][\w-]*)(?::[\w-]+(?:\([^)]*\))?)*$/);
      if (!m) continue;
      if (!found.has(m[1])) found.set(m[1], new Set());
      for (const p of props) found.get(m[1]).add(p);
    }
  }
  return found;
}

export function jsxClasses(text) {
  const out = new Set();
  const lits = [
    ...text.matchAll(/className=\{?\s*["'`]([^"'`]+)["'`]/g),
    ...text.matchAll(/className=\{[^}]*\}/g),
  ];
  for (const m of lits) {
    const raw = m[1] ?? m[0];
    for (const s of raw.matchAll(/["'`]([^"'`]*)["'`]/g)) for (const t of s[1].split(/\s+/)) if (/^[a-zA-Z][\w-]*$/.test(t)) out.add(t);
    if (m[1]) for (const t of m[1].split(/\s+/)) if (/^[a-zA-Z][\w-]*$/.test(t)) out.add(t);
  }
  return out;
}

export function collisions() {
  const layout = new Map();
  for (const f of walk(join(ROOT, "app/styles"), [".css"])) {
    for (const [cls, props] of bareLayoutClasses(readFileSync(f, "utf8"))) {
      if (!layout.has(cls)) layout.set(cls, { props: new Set(), files: new Set() });
      const e = layout.get(cls);
      props.forEach((p) => e.props.add(p));
      e.files.add(relative(ROOT, f));
    }
  }
  const users = new Map();
  for (const f of walk(join(ROOT, "app"), [".tsx"])) {
    for (const cls of jsxClasses(readFileSync(f, "utf8"))) {
      if (!layout.has(cls)) continue;
      if (!users.has(cls)) users.set(cls, new Set());
      users.get(cls).add(relative(ROOT, f));
    }
  }
  const out = [];
  for (const [cls, files] of users) {
    if (files.size < 2) continue;
    const e = layout.get(cls);
    out.push({ classe: cls, ecrans: [...files].sort(), proprietes: [...e.props].sort(), feuilles: [...e.files].sort() });
  }
  return out.sort((a, b) => a.classe.localeCompare(b.classe));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const list = collisions();
  if (process.argv.includes("--json")) console.log(JSON.stringify(list, null, 2));
  else for (const c of list) console.log(`${c.classe.padEnd(28)} ${c.ecrans.length} écrans  (${c.proprietes.join(", ")})\n    ${c.ecrans.join("\n    ")}`);
}
