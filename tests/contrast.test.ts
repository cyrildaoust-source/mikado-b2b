import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Constat 51 : textes secondaires lisibles, 4,5 pour 1 au moins sur les fonds clairs.
const css = readFileSync(new URL("../app/styles/studio.css", import.meta.url), "utf8");
const token = (name: string) => {
  const m = css.match(new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`, "i"));
  assert.ok(m, `jeton --${name} absent`);
  return m![1];
};
const lum = (hex: string) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ratio = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};

test("contraste : --ink-2 et --ink-3 sur papier, fond, champ et laiton clair", () => {
  for (const ink of ["ink", "ink-2", "ink-3"])
    for (const bg of ["paper", "ground", "field", "brass-bg"])
      assert.ok(ratio(token(ink), token(bg)) >= 4.5, `--${ink} sur --${bg} : ${ratio(token(ink), token(bg)).toFixed(2)}`);
});
