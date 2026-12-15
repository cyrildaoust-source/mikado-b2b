// Coquille et système partagé, relecture 4 (15/12/2026, lot A) : ces tests
// refusent le retour des défauts 2, 9, 10, 11, 13, 18, 19, 21 et des
// références M5 (barre d'onglets) et W8 (pourquoi un devis sort).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { matchReason } from "../app/domain/search-fold";
import { kpiDelta } from "../app/components/ui/kpi-card";

const read = (p: string) => readFileSync(p, "utf8");

test("calques : la page ne bouge pas, la gouttière est rendue en marge intérieure", () => {
  const css = read("app/styles/coquille.css");
  assert.match(css, /html body\[data-scroll-locked\]\s*\{[^}]*margin-right:\s*0 !important;[^}]*padding-right:\s*var\(--gouttiere, 0px\) !important/);
  assert.match(read("app/routes/app.tsx"), /--gouttiere/);
  // Largeur figée au clic sans arrondi : un bouton ne s'élargit pas à l'ouverture.
  assert.doesNotMatch(read("app/lib/steady-buttons.ts"), /Math\.ceil\(width\)/);
});

test("déclencheurs shadcn : la ref traverse (infobulle sur un menu du rail)", () => {
  for (const [f, name] of [
    ["dropdown-menu", "DropdownMenuTrigger"],
    ["tooltip", "TooltipTrigger"],
    ["popover", "PopoverTrigger"],
    ["sheet", "SheetTrigger"],
    ["dialog", "DialogTrigger"],
    ["alert-dialog", "AlertDialogTrigger"],
    ["collapsible", "CollapsibleTrigger"],
  ])
    assert.match(read(`app/components/ui/${f}.tsx`), new RegExp(`const ${name} = React\\.forwardRef`), name);
});

test("rail : 32 px pour chaque rubrique, infobulle sans zone de passage", () => {
  const nav = read("app/components/shell/ProNav.tsx");
  assert.match(nav, /shell-item flex h-8 min-h-0/);
  assert.match(nav, /<Tooltip disableHoverableContent>/);
});

test("case d'en-tête : la sélection partielle dessine un tiret", () => {
  const src = read("app/components/ui/checkbox.tsx");
  assert.match(src, /MinusIcon/);
  assert.match(src, /data-\[state=indeterminate\]:bg-primary/);
});

test("téléphone : barre d'onglets à quatre rubriques et « Plus », même hauteur dans l'en-tête", () => {
  const nav = read("app/components/shell/ProNav.tsx");
  assert.match(nav, /TAB_PAGES = \["\/app", "\/app\/devis", "\/app\/utilisateurs", "\/app\/catalogue"\]/);
  assert.match(nav, /t\("Plus"\)/);
  assert.doesNotMatch(nav, /size="sm"\s*aria-label=\{t\("Nouveau devis"\)\}/);
  assert.match(read("app/styles/coquille.css"), /--tabs-h:/);
  // La feuille de tri ne redit pas le choix coché dessous.
  assert.match(read("app/components/ui/choice-sheet.tsx"), /<SheetDescription className="sr-only">/);
});

test("chiffres clés : écart au signe juste, courbe dès que la série existe", () => {
  assert.deepEqual(kpiDelta(5, 5), { text: "stable", tone: "neutral" });
  assert.deepEqual(kpiDelta(7, 4), { text: "+3", tone: "good" });
  assert.deepEqual(kpiDelta(3, 4), { text: "−1", tone: "bad" });
  assert.equal(kpiDelta(150, 100, { percent: true }).text, "+50 %");
  assert.equal(kpiDelta(0, 0, { better: "none" }).tone, "neutral");
  assert.match(read("app/components/ui/kpi-card.tsx"), /const curve = !!trend && trend\.length > 1 && !empty;/);
  assert.match(read("app/services/admin-home.server.ts"), /previous: \{/);
});

test("fiche devis : tailles de l'échelle commune, un seul bord gauche", () => {
  assert.doesNotMatch(read("app/styles/outil.css"), /\.total-hero > strong \{\s*font-size: 28px/);
  const charte = read("app/styles/charte.css");
  assert.doesNotMatch(charte, /font-size: 1\.05rem/);
  assert.doesNotMatch(charte, /\.lot-delivery \{[^}]*font-size: 0\.9rem/);
  assert.doesNotMatch(charte, /\.lot-delivery \{[^}]*margin: 8px 2px 0/);
  assert.match(read("app/styles/admin.css"), /\.admin-funnel \{[^}]*padding: var\(--radius-small\) 0 var\(--control-pad\)/);
});

test("palette : un devis trouvé par une ligne dit laquelle", () => {
  const state = JSON.stringify({ rooms: [{ lines: [{ vendor: "Verpan", sku: "VP-1", name: "Panthella" }, { vendor: "Verpan", sku: "VP-2", name: "Flowerpot" }] }] });
  assert.deepEqual(matchReason({ title: "Bureau Flagey", customer: "SCI", number: "AAI-1", state }, "verpan"), { vendor: "Verpan", lines: 2 });
  assert.deepEqual(matchReason({ title: "Bureau Flagey", state }, "vp-2"), { sku: "VP-2" });
  assert.deepEqual(matchReason({ title: "Bureau Flagey", state }, "flowerpot"), { name: "Flowerpot" });
  // Le titre suffit : rien à ajouter.
  assert.equal(matchReason({ title: "Bureau Flagey", state }, "flagey"), null);
  assert.equal(matchReason({ title: "X", state: "{illisible" }, "verpan"), null);
});
