import { readFileSync } from "node:fs";
import { join } from "node:path";
import { twMerge } from "tailwind-merge";
import ts from "typescript";
import type { Plugin } from "vite";
import type { Conflicts } from "../../app/lib/merge-classes";
import { JETONS, jeton, type NomJeton } from "../../app/design/jetons";
import { fichiers } from "./controle.mjs";
import { RACINE } from "./jetons.mjs";

export function collectClasses(source: ts.SourceFile, tokens: Set<string>) {
  const collect = (node: ts.Node) => {
    if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node)) {
      for (const token of node.text.split(/\s+/)) if (token) tokens.add(token);
    }

    ts.forEachChild(node, collect);
  };
  collect(source);
}

function classesProjet() {
  const tokens = new Set<string>();
  for (const dir of ["components", "routes", "lib"]) {
    for (const file of fichiers(join(RACINE, "app", dir), [".tsx", ".ts"])) {
      if (file.endsWith(".server.ts")) continue;
      const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest);
      collectClasses(source, tokens);
    }
  }

  return tokens;
}

// Aucune table Tailwind à entretenir. Par exemple « p-2 » remplace « px-4 »
// tandis que « px-4 » doit garder le « p-2 » qui définit l'espacement vertical.
export function conflits(tokens: Set<string>): Conflicts {
  // Seules les classes reconnues par Tailwind sont dédoublées.
  const classes = Array.from(tokens).filter((name) => twMerge(name, name) === name).sort();
  const groups = new Map<string, string[]>();

  for (const name of classes) {
    const conflicts = classes.filter((prev) => twMerge(prev, name) === name).join(" ");
    const group = groups.get(conflicts);

    if (group) group.push(name);
    else groups.set(conflicts, [name]);
  }

  return Array.from(groups, ([conflicts, group]) => {
    const names = group.join(" ");
    const extra = conflicts.split(" ").filter((name) => !group.includes(name)).join(" ");

    return extra ? [names, extra] : names;
  });
}

const noms = new Map<string, string>();

for (const name of Object.keys(JETONS)) {
  // SAFETY: name vient des clés du dictionnaire généré JETONS.
  noms.set(name, jeton(name as NomJeton));
}

// Seuls les appels directs à la fonction importée sont remplacés. En cas
// d'alias, de nom masqué ou d'argument variable, garder le code applicatif.
export function remplacerJetons(code: string, id: string) {
  const page = ts.createSourceFile(id, code, ts.ScriptTarget.Latest, true);
  const changes: { start: number; end: number; value: string }[] = [];
  let imported = false;
  let ambiguous = false;

  function visit(node: ts.Node) {
    if (!ts.isIdentifier(node) || node.text !== "jeton") {
      ts.forEachChild(node, visit);

      return;
    }

    const parent = node.parent;

    if (ts.isImportSpecifier(parent) && !parent.propertyName) {
      const declaration = parent.parent.parent.parent;

      if (ts.isImportDeclaration(declaration) &&
          ts.isStringLiteral(declaration.moduleSpecifier) &&
          declaration.moduleSpecifier.text.endsWith("/design/jetons")) imported = true;

      return;
    }

    if (!ts.isCallExpression(parent) || parent.expression !== node) {
      ambiguous = true;

      return;
    }

    const [arg] = parent.arguments;

    if (parent.arguments.length !== 1 || !ts.isStringLiteral(arg)) return;
    const value = noms.get(arg.text);

    if (value !== undefined) changes.push({ start: node.getStart(page), end: parent.end, value });
  }

  visit(page);

  if (!imported || ambiguous || !changes.length) return;

  for (const { start, end, value } of changes.reverse())
    code = code.slice(0, start) + JSON.stringify(value) + code.slice(end);

  return code;
}

const classesId = "\0mikado-classes";

// Regrouper uniquement les fichiers du même ensemble de pages. Par exemple,
// importer un bouton ne doit pas télécharger les fenêtres et menus Radix.
function moduleClient(id: string) {
  if (
    /\/node_modules\/(react|react-dom|react-router|scheduler)\//.test(id) ||
    id === "\0commonjsHelpers.js"
  ) return "framework";

  if (
    id.includes("@vercel/speed-insights/") ||
    id.includes("vite/preload-helper") ||
    /\/app\/i18n\/(core|react|elision|dictionaries\.browser)\.tsx?$/.test(id) ||
    /\/app\/domain\/(one-of|brand)\.ts$/.test(id) ||
    /\/app\/lib\/(nonce|offline|steady-buttons|style-zone)\.tsx?$/.test(id) ||
    /\/app\/components\/(ui\/Toast|MesureVitesse)\.tsx$/.test(id)
  ) return "racine";

  if (
    id === classesId ||
    /\/app\/lib\/(utils|merge-classes)\.ts$/.test(id) ||
    id.endsWith('/app/components/ui/button.tsx') ||
    /\/node_modules\/(clsx|class-variance-authority|@radix-ui\/react-(slot|compose-refs))\//.test(id) ||
    /\/@radix-ui\/utils\/dist\/(react|type-checking)\.mjs$/.test(id)
  ) return "boutons";
}

export function designClient(): Plugin {
  return {
    name: "mikado-design-client",
    apply: "build",
    applyToEnvironment: (e) => e.name === "client",
    enforce: "pre",
    configEnvironment(name) {
      if (name !== "client") return;

      // Le manifeste de React Router précharge déjà les imports transitifs.
      const output = {
        onlyExplicitManualChunks: true,
        hoistTransitiveImports: false,
        manualChunks: moduleClient,
      };

      return { build: { rollupOptions: { output } } };
    },
    resolveId(source, importer) {
      if (source === "tailwind-merge" && importer?.endsWith("/app/lib/utils.ts")) return classesId;
    },
    load(id) {
      if (id !== classesId) return;
      const groups = conflits(classesProjet());

      return 'import { mergeClasses } from "/app/lib/merge-classes"; export const twMerge = mergeClasses(' + JSON.stringify(groups) + ');';
    },
    transform(code, id) {
      if (code.includes("/design/jetons") && /\.tsx?$/.test(id)) return remplacerJetons(code, id);
    },
  };
}
