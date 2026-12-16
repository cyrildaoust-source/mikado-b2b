import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  entries,
  filterEntries,
} from "../app/components/shadcn-gallery/entries";

test("chaque composant installé a une fiche unique et des exemples", () => {
  const ui = readdirSync("app/components/ui")
    .filter((name) => /^[a-z].*\.tsx$/.test(name))
    .map((name) => name.slice(0, -4));
  assert.deepEqual(entries.map((c) => c.id).sort(), ui.sort());
  for (const { id, Demo } of entries) {
    assert.match(
      renderToStaticMarkup(createElement(Demo)),
      /data-example=/,
      id,
    );
  }
});

test("recherche par nom shadcn, usage ou terme français", () => {
  const search = (term: string) => filterEntries(term).map((c) => c.id);
  assert.deepEqual(search("DropdownMenu"), ["dropdown-menu"]);
  assert.deepEqual(search("actions autres"), ["dropdown-menu"]);
  assert.deepEqual(search("INDETERMINE"), ["checkbox"]);
  assert.deepEqual(search("⌘K"), ["command"]);
  assert.deepEqual(search("inconnu"), []);
  assert.equal(search("  ").length, entries.length);
});
