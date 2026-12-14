// Passe les éléments HTML de l'outil sur les composants shadcn/ui :
// <button> → <Button>, <input> → <Input>, <textarea> → <Textarea>.
// Les classes de la charte deviennent des variantes (primary, danger,
// text-button, small) ; le reste des classes et des attributs est gardé tel
// quel. Le rendu HTML ne change pas (voir app/components/ui/button.tsx).
//
//   npx tsx scripts/shadcn-codemod.ts            réécrit les fichiers
//   npx tsx scripts/shadcn-codemod.ts --check    liste les fichiers à passer (code 1)
//
// Rejouable : à relancer après une fusion qui ajoute des éléments natifs.
// tests/shadcn-composants.test.ts refuse un <button>, <input> ou <textarea>
// écrit à la main dans app/.
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

const RACINE = path.resolve(import.meta.dirname, "..", "app");
const UI = path.join(RACINE, "components", "ui");

const TAGS: Record<string, { composant: string; module: string }> = {
  button: { composant: "Button", module: "~/components/ui/button" },
  input: { composant: "Input", module: "~/components/ui/input" },
  textarea: { composant: "Textarea", module: "~/components/ui/textarea" },
};

const VARIANTES: Record<string, string> = {
  primary: 'variant="primary"',
  danger: 'variant="destructive"',
  "text-button": 'variant="link"',
};
const TAILLES: Record<string, string> = { small: 'size="sm"' };

export function fichiersApp(dir = RACINE): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return p === UI ? [] : fichiersApp(p);
    return e.name.endsWith(".tsx") ? [p] : [];
  });
}

type Remplacement = { debut: number; fin: number; texte: string };

/** Classes d'un bouton → variante, taille et classes restantes. */
function classesBouton(valeur: string): { attrs: string[]; reste: string } {
  const attrs: string[] = [];
  const reste: string[] = [];
  let variante = false;
  let taille = false;
  for (const c of valeur.split(/\s+/).filter(Boolean)) {
    if (!variante && VARIANTES[c]) {
      attrs.push(VARIANTES[c]);
      variante = true;
    } else if (!taille && TAILLES[c]) {
      attrs.push(TAILLES[c]);
      taille = true;
    } else reste.push(c);
  }
  return { attrs, reste: reste.join(" ") };
}

export function convertir(source: string, fichier = "x.tsx"): { texte: string; tags: Set<string> } {
  const sf = ts.createSourceFile(fichier, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const remplacements: Remplacement[] = [];
  const tags = new Set<string>();
  const visiter = (n: ts.Node) => {
    if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n) || ts.isJsxClosingElement(n)) {
      const nom = n.tagName.getText(sf);
      const cible = TAGS[nom];
      if (cible) {
        tags.add(nom);
        remplacements.push({ debut: n.tagName.getStart(sf), fin: n.tagName.getEnd(), texte: cible.composant });
        if (nom === "button" && !ts.isJsxClosingElement(n)) {
          for (const a of n.attributes.properties) {
            if (!ts.isJsxAttribute(a) || a.name.getText(sf) !== "className") continue;
            if (!a.initializer || !ts.isStringLiteral(a.initializer)) continue;
            const { attrs, reste } = classesBouton(a.initializer.text);
            if (!attrs.length) continue;
            const texte = [...attrs, ...(reste ? [`className="${reste}"`] : [])].join(" ");
            remplacements.push({ debut: a.getStart(sf), fin: a.getEnd(), texte });
          }
        }
      }
    }
    ts.forEachChild(n, visiter);
  };
  visiter(sf);
  if (!remplacements.length) return { texte: source, tags };
  let texte = source;
  for (const r of remplacements.sort((a, b) => b.debut - a.debut))
    texte = texte.slice(0, r.debut) + r.texte + texte.slice(r.fin);
  return { texte: ajouterImports(texte, tags), tags };
}

function ajouterImports(texte: string, tags: Set<string>): string {
  const lignes = [...tags]
    .map((t) => TAGS[t])
    .filter((c) => !new RegExp(`import \\{[^}]*\\b${c.composant}\\b[^}]*\\} from "${c.module}"`).test(texte))
    .map((c) => `import { ${c.composant} } from "${c.module}";`);
  if (!lignes.length) return texte;
  // Après le dernier import du début du fichier.
  const sf = ts.createSourceFile("x.tsx", texte, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const imports = sf.statements.filter(ts.isImportDeclaration);
  const pos = imports.length ? imports[imports.length - 1].getEnd() : 0;
  return texte.slice(0, pos) + (pos ? "\n" : "") + lignes.join("\n") + (pos ? "" : "\n") + texte.slice(pos);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const check = process.argv.includes("--check");
  const touches: string[] = [];
  for (const f of fichiersApp()) {
    const avant = fs.readFileSync(f, "utf8");
    const { texte } = convertir(avant, f);
    if (texte === avant) continue;
    touches.push(path.relative(process.cwd(), f));
    if (!check) fs.writeFileSync(f, texte);
  }
  console.log(touches.join("\n") || "rien à passer");
  if (check && touches.length) process.exit(1);
}
