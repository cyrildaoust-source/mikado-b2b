import { test } from "node:test";
import assert from "node:assert/strict";
import { twMerge } from "tailwind-merge";
import { jeton } from "../app/design/jetons";
import { mergeClasses } from "../app/lib/merge-classes";
import { conflits, remplacerJetons } from "../scripts/design-system/client";

test("les classes du navigateur donnent la même chaîne que le rendu serveur", () => {
  const cases = [
    "px-4 p-2",
    "p-2 px-4",
    "px-4 px-2 lg:px-4 lg:px-2",
    "text-sm text-primary text-xs nav-search nav-search",
    "h-8 w-9 size-9 w-9",
    "whitespace-normal whitespace-nowrap",
    "justify-center justify-start bg-primary bg-muted text-muted-foreground",
    "[&_svg:not([class*='size-'])]:size-4 [&_svg:not([class*='size-'])]:size-3",
    "size-8 [&_svg]:size-3 text-primary text-xs",
    "px-4 p-2 px-4",
  ];

  const tokens = new Set(cases.flatMap((row) => row.split(" ")));
  const merge = mergeClasses(conflits(tokens));

  for (const value of cases) assert.equal(merge(value), twMerge(value));
});

test("seuls les appels statiques au jeton du design sont résolus à la compilation", () => {
  const file = "app/Logo.tsx";
  const header = 'import { jeton } from "../design/jetons";';
  const code = header + 'const logo = <svg height={jeton("--taille-18")} />; const color = jeton("--mikado");';
  const expected = header + 'const logo = <svg height={"' + jeton("--taille-18") + '"} />; const color = "' + jeton("--mikado") + '";';

  assert.equal(remplacerJetons(code, file), expected);
  assert.equal(remplacerJetons(code.replace("/design/jetons", "/autre"), file), undefined);
  assert.equal(remplacerJetons(header + 'jeton(nom); // jeton("--taille-18")', file), undefined);
  assert.equal(remplacerJetons(header + 'function f(jeton) { return jeton("--taille-18"); }', file), undefined);
});
