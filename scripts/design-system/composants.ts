import { readFileSync, readdirSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import ts from "typescript";
import type { Plugin } from "vite";
import { controler, fichiers } from "./controle.mjs";
import { RACINE } from "./jetons.mjs";
import { cibleSimple } from "../shadcn-codemod";

type Alerte = { fichier: string; ligne: number; regle: string; detail: string };
const ui = join(RACINE, "app/components/ui");

export function analyserComposants(source: string, fichier: string) {
  const page = ts.createSourceFile(
    fichier,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const imports = new Map<string, string>();
  const usages = new Map<string, number>();
  const alertes: Alerte[] = [];
  for (const statement of page.statements) {
    if (
      !ts.isImportDeclaration(statement) ||
      !ts.isStringLiteral(statement.moduleSpecifier)
    )
      continue;
    const chemin = statement.moduleSpecifier.text;
    const module = chemin.startsWith("~/")
      ? resolve(RACINE, "app", chemin.slice(2))
      : resolve(dirname(fichier), chemin);
    const noms = statement.importClause?.namedBindings;
    if (dirname(module) !== ui || !noms || !ts.isNamedImports(noms)) continue;
    for (const elem of noms.elements)
      if (!elem.isTypeOnly)
        imports.set(elem.name.text, basename(module, ".tsx"));
  }
  function visiter(n: ts.Node) {
    if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) {
      const nom = n.tagName.getText(page);
      const composant = imports.get(nom);
      if (composant) usages.set(composant, (usages.get(composant) ?? 0) + 1);
      const attribut = (name: string) => {
        for (const a of n.attributes.properties)
          if (ts.isJsxAttribute(a) && a.name.getText(page) === name)
            return a.initializer && ts.isStringLiteral(a.initializer)
              ? a.initializer.text
              : true;
        return undefined;
      };
      const cible =
        nom === "input" && attribut("type") === "checkbox"
          ? "Checkbox"
          : nom === "input" && attribut("type") === "radio"
            ? "RadioGroupItem"
            : nom === "button" && attribut("role") === "tab"
              ? "TabsTrigger"
              : nom === "button" && attribut("aria-pressed") !== undefined
                ? "Toggle"
                : cibleSimple(n, page)?.composant;
      if (cible && dirname(fichier) !== ui)
        alertes.push({
          fichier: relative(RACINE, fichier),
          ligne: page.getLineAndCharacterOfPosition(n.getStart(page)).line + 1,
          regle: "shadcn",
          detail: `Utiliser ${cible} pour <${nom}>`,
        });
    }
    ts.forEachChild(n, visiter);
  }
  visiter(page);
  return { usages, alertes };
}

export function rapportComposants() {
  const modules = readdirSync(ui)
    .filter((nom) => /^[a-z].*\.tsx$/.test(nom))
    .map((nom) => basename(nom, ".tsx"));
  const cibles = fichiers(join(RACINE, "app"), [".tsx"]) as string[];
  const controles = cibles.map((fichier) => ({
    fichier: relative(RACINE, fichier),
    ...analyserComposants(readFileSync(fichier, "utf8"), fichier),
  }));
  const alertes: Alerte[] = [
    ...controler(),
    ...controles.flatMap((c) => c.alertes),
  ];
  const composants = modules.map((nom) => {
    const fichiers = controles.filter(
      (c) =>
        c.usages.has(nom) &&
        !c.fichier.startsWith("app/components/shadcn-gallery/") &&
        !["app/components/DesignReview.tsx", "app/routes/mark.tsx"].includes(
          c.fichier,
        ),
    );
    return {
      nom,
      usages: fichiers.reduce((n, c) => n + (c.usages.get(nom) ?? 0), 0),
      fichiers: fichiers.map((c) => c.fichier),
    };
  });
  const variables: Record<string, number> = {};
  for (const fichier of fichiers(join(RACINE, "app/styles"), [".css"])) {
    if (basename(fichier) === "critique.css") continue;
    const css = readFileSync(fichier, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    for (const [, variable] of css.matchAll(/var\(\s*(--[\w-]+)/g))
      variables[variable] = (variables[variable] ?? 0) + 1;
  }
  return { controles: controles.length, composants, alertes, variables };
}

export function rapportDesign(): Plugin {
  const id = "virtual:mikado-design";
  return {
    name: "mikado-design",
    resolveId(source) {
      if (source === id) return "\0" + id;
    },
    load(source) {
      if (source !== "\0" + id) return;
      for (const fichier of fichiers(join(RACINE, "app"), [
        ".ts",
        ".tsx",
        ".css",
        ".json",
      ]))
        this.addWatchFile(fichier);
      return "export default " + JSON.stringify(rapportComposants());
    },
  };
}
