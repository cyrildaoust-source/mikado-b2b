import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

// Constat 51 : textes secondaires lisibles, 4,5 pour 1 au moins sur les fonds clairs.
const css = read("app/styles/studio.css");
const token = (name: string, source = css) => {
  const m = source.match(new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`, "i"));
  assert.ok(m, `jeton --${name} absent`);
  return m![1];
};
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const lumRgb = (c: number[]) => {
  const l = c.map((x) => x / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2];
};
const lum = (hex: string) => lumRgb(rgb(hex));
const ratioLum = (a: number, b: number) => {
  const [x, y] = [a, b].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};
const ratio = (a: string, b: string) => ratioLum(lum(a), lum(b));
/** Couleur avec transparence, composée sur son fond (relecture 5, défaut 6 :
 * text-foreground/60 sur le gris des onglets donnait 4,30:1). */
const over = (fg: string, alpha: number, bg: string) => {
  const f = rgb(fg);
  const b = rgb(bg);
  return f.map((x, i) => Math.round(x * alpha + b[i] * (1 - alpha)));
};
/** Le plus strict de deux calculs : composée sur son fond, et composée sur
 * blanc puis comparée au fond (méthode du relecteur, qui mesurait 4,30:1). */
const ratioOver = (fg: string, alpha: number, bg: string) =>
  Math.min(
    ratioLum(lumRgb(over(fg, alpha, bg)), lum(bg)),
    ratioLum(lumRgb(over(fg, alpha, "#ffffff")), lum(bg)),
  );

test("contraste : --ink-2 et --ink-3 sur papier, fond, champ et laiton clair", () => {
  for (const ink of ["ink", "ink-2", "ink-3"])
    for (const bg of ["paper", "ground", "field", "brass-bg"])
      assert.ok(ratio(token(ink), token(bg)) >= 4.5, `--${ink} sur --${bg} : ${ratio(token(ink), token(bg)).toFixed(2)}`);
});

test("composition : une couleur à 60 % sur le gris tombe sous 4,5:1, à 100 % non", () => {
  // Le cas mesuré par la relecture 5 : #0d0d0d à 60 % sur #ecece8.
  assert.ok(ratioOver("#0d0d0d", 0.6, "#ecece8") < 4.5);
  assert.equal(ratioOver("#0d0d0d", 1, "#ecece8").toFixed(2), ratio("#0d0d0d", "#ecece8").toFixed(2));
});

/** Jetons effectifs de l'admin : le bloc « Contraste » d'ecrans.css (07/12/2026)
 * a le dernier mot sur --ink, --ink-2, --ink-3 et --ground ; --surface vient
 * de studio.css. */
const ecrans = read("app/styles/ecrans.css");
const live = ecrans.slice(ecrans.indexOf("---- Contraste (Cyril"));
const admin = {
  foreground: token("ink", live),
  "muted-foreground": token("ink-2", live),
  "(--ink-2)": token("ink-2", live),
  "(--ink-3)": token("ink-3", live),
  primary: token("mikado", live),
} as Record<string, string>;
const grounds = { "--ground (bg-muted)": token("ground", live), "--surface": token("surface") };

test("onglets segmentés : libellé inactif et compteur à 4,5:1 sur le fond gris, compteur plus discret", () => {
  const tabs = read("app/components/ui/tabs.tsx");
  const trigger = tabs.slice(tabs.indexOf("const tabsTriggerClass"), tabs.indexOf("\n]", tabs.indexOf("const tabsTriggerClass")));
  // Couleur du libellé au repos : la première classe text-<couleur> du déclencheur.
  const label = /\stext-(foreground|muted-foreground|\(--ink-[23]\))(?:\/(\d+))?\s/.exec(trigger);
  assert.ok(label, "couleur du libellé d'onglet introuvable");
  const alpha = label![2] ? Number(label![2]) / 100 : 1;
  const ground = grounds["--ground (bg-muted)"];
  const labelRatio = ratioOver(admin[label![1]], alpha, ground);
  assert.ok(labelRatio >= 4.5, `libellé inactif : ${labelRatio.toFixed(2)}:1`);
  const count = /tabCountClass = "[^"]*text-(\(--ink-[23]\)|muted-foreground)(?:\/(\d+))?/.exec(tabs);
  assert.ok(count, "compteur d'onglet introuvable");
  const countAlpha = count![2] ? Number(count![2]) / 100 : 1;
  const countRatio = ratioOver(admin[count![1]], countAlpha, ground);
  assert.ok(countRatio >= 4.5, `compteur : ${countRatio.toFixed(2)}:1`);
  // Hiérarchie : le compteur est plus clair que le libellé (défaut 13).
  assert.ok(countRatio < labelRatio, "le compteur doit être plus discret que le libellé");
  // Un seul dessin de compteur : NavTabs, les vues des listes et Commandes.
  for (const f of ["app/components/ui/nav-tabs.tsx", "app/components/lists/Filters.tsx", "app/routes/app.commandes.tsx"])
    assert.match(read(f), /TabCount/, f);
});

function* tsx(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* tsx(p);
    else if (p.endsWith(".tsx")) yield p;
  }
}

test("texte avec transparence (text-…/NN) : 4,5:1 sur blanc et sur le fond gris, composé", () => {
  const root = new URL("../app/", import.meta.url).pathname;
  const bad: string[] = [];
  for (const file of tsx(root)) {
    const src = readFileSync(file, "utf8");
    for (const m of src.matchAll(/(?<![\w-])text-(foreground|muted-foreground|primary|\(--ink-[23]\))\/(\d+)\b/g)) {
      const fg = admin[m[1]];
      for (const [name, bg] of Object.entries(grounds)) {
        const r = ratioOver(fg, Number(m[2]) / 100, bg);
        if (r < 4.5) bad.push(`${file.slice(root.length)} : ${m[0]} sur ${name} = ${r.toFixed(2)}:1`);
      }
    }
  }
  assert.deepEqual(bad, []);
});
