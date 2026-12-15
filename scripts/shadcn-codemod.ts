// Passe les éléments HTML simples de l'outil sur les composants shadcn/ui :
// <button> → <Button>, <input> → <Input>, <textarea> → <Textarea>,
// <select> → <NativeSelect>, au dessin
// shadcn natif. Les classes de la charte deviennent des variantes : rien →
// outline, primary → default, danger → destructive, text-button → link,
// small → sm. Un bouton qui porte une autre classe (tuile photo, pastille,
// outil du mood board…) garde son dessin : il passera sur la primitive qui
// lui va (Toggle, DropdownMenuItem…). Les champs gardent leurs classes.
//
//   npx tsx scripts/shadcn-codemod.ts            réécrit les fichiers
//   npx tsx scripts/shadcn-codemod.ts --check    liste les fichiers à passer (code 1)
//
// Rejouable après une fusion. tests/shadcn.test.ts refuse un bouton ou un
// champ simple écrit à la main.
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

const RACINE = path.resolve(import.meta.dirname, "..", "app");
const UI = path.join(RACINE, "components", "ui");

const TAGS: Record<string, { composant: string; module: string }> = {
  button: { composant: "Button", module: "~/components/ui/button" },
  input: { composant: "Input", module: "~/components/ui/input" },
  textarea: { composant: "Textarea", module: "~/components/ui/textarea" },
  select: { composant: "NativeSelect", module: "~/components/ui/native-select" },
};

const VARIANTES: Record<string, string | null> = {
  primary: null,
  danger: 'variant="destructive"',
  destructive: 'variant="destructive"',
  "text-button": 'variant="link"',
  "link-button": 'variant="link"',
};
const TAILLES: Record<string, string> = { small: 'size="sm"', compact: 'size="sm"' };
const SANS_EFFET = new Set(["button"]);
const CHAMPS_TEXTE = new Set(["text", "email", "search", "tel", "number", "password", "url", "date", "time"]);

export function fichiersApp(dir = RACINE): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return p === UI ? [] : fichiersApp(p);
    return e.name.endsWith(".tsx") ? [p] : [];
  });
}

type Remplacement = { debut: number; fin: number; texte: string };

/** Classes d'un bouton → attributs shadcn, ou null si une classe n'est pas de la charte. */
function attributsBouton(valeur: string): string[] | null {
  const classes = valeur.split(/\s+/).filter(Boolean);
  if (!classes.every((c) => c in VARIANTES || c in TAILLES || SANS_EFFET.has(c))) return null;
  const variante = classes.find((c) => c in VARIANTES);
  const taille = classes.find((c) => c in TAILLES);
  return [variante ? VARIANTES[variante] : 'variant="outline"', taille ? TAILLES[taille] : null].filter(
    (a): a is string => !!a,
  );
}

/** Valeur d'un attribut texte : undefined si absent, false si calculé ou si l'élément a un spread. */
function attribut(n: ts.JsxOpeningLikeElement, nom: string, sf: ts.SourceFile): string | undefined | false {
  let valeur: string | undefined | false;
  for (const a of n.attributes.properties) {
    if (ts.isJsxSpreadAttribute(a)) return false;
    if (a.name.getText(sf) !== nom) continue;
    valeur = a.initializer && ts.isStringLiteral(a.initializer) ? a.initializer.text : false;
  }
  return valeur;
}

const TYPES_NON_TEXTE = new Set(["checkbox", "radio", "hidden", "file", "range", "color", "submit", "button", "image", "reset"]);

function attributsElement(nom: string, n: ts.JsxOpeningLikeElement, sf: ts.SourceFile): string[] | null {
  // Boutons de la barre d'enregistrement Shopify (App Bridge) : natifs, lus
  // par l'admin Shopify (attribut variant).
  if (n.attributes.properties.some((a) => ts.isJsxAttribute(a) && a.name.getText(sf) === "variant")) return null;
  if (nom !== "button") {
    if (nom !== "input") return [];
    const type = attribut(n, "type", sf);
    if (typeof type === "string") return TYPES_NON_TEXTE.has(type) ? null : [];
    // type calculé : champ texte seulement si aucune valeur non texte n'y figure.
    const expr = n.attributes.properties.find((a) => ts.isJsxAttribute(a) && a.name.getText(sf) === "type");
    const texte = expr ? expr.getText(sf) : "";
    return [...TYPES_NON_TEXTE].some((t) => texte.includes(`"${t}"`)) ? null : [];
  }
  // Choix, onglets et options (aria-pressed, aria-selected, role) : leur état
  // choisi vient de la charte ; ils passeront sur Toggle, Tabs ou Command.
  if (["aria-pressed", "aria-selected", "aria-current", "role"].some((a) => attribut(n, a, sf) !== undefined))
    return null;
  const classe = attribut(n, "className", sf);
  if (classe === false) return null;
  return attributsBouton(classe ?? "");
}

export function convertir(source: string, fichier = "x.tsx"): { texte: string; tags: Set<string> } {
  const sf = ts.createSourceFile(fichier, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const remplacements: Remplacement[] = [];
  const tags = new Set<string>();
  const visiter = (n: ts.Node) => {
    if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n)) {
      const ouvrant = ts.isJsxElement(n) ? n.openingElement : n;
      const nom = ouvrant.tagName.getText(sf);
      const cible = TAGS[nom];
      // Barre d'enregistrement Shopify (boutons natifs lus par l'admin) et
      // menus <details> (leurs lignes passeront sur DropdownMenuItem) : on
      // n'y touche pas.
      const ancetreExclu = (() => {
        for (let p: ts.Node | undefined = n.parent; p; p = p.parent)
          if (ts.isJsxElement(p) && ["SaveBar", "details"].includes(p.openingElement.tagName.getText(sf))) return true;
        return false;
      })();
      const attrs = cible && !(ancetreExclu && nom === "button") ? attributsElement(nom, ouvrant, sf) : null;
      if (cible && attrs) {
        tags.add(nom);
        remplacements.push({
          debut: ouvrant.tagName.getStart(sf),
          fin: ouvrant.tagName.getEnd(),
          texte: [cible.composant, ...attrs].join(" "),
        });
        for (const a of nom === "button" ? ouvrant.attributes.properties : [])
          if (ts.isJsxAttribute(a) && a.name.getText(sf) === "className")
            remplacements.push({ debut: a.getFullStart(), fin: a.getEnd(), texte: "" });
        if (ts.isJsxElement(n))
          remplacements.push({
            debut: n.closingElement.tagName.getStart(sf),
            fin: n.closingElement.tagName.getEnd(),
            texte: cible.composant,
          });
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
