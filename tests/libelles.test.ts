import test from "node:test";
import assert from "node:assert/strict";
import { LIBELLES } from "../app/i18n/libelles";
import { nl } from "../app/i18n/nl";
import { en } from "../app/i18n/en";

test("constat 25 : chaque libellé commun a sa traduction", () => {
  const missing = Object.values(LIBELLES).filter((k) => !(k in nl) || !(k in en));
  assert.deepEqual(missing, []);
});
