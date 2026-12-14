import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeEntities } from "../app/domain/html-text";

test("texte d'une page d'éditeur : entités et espaces", () => {
  assert.equal(decodeEntities("  Bois &amp; lin\n &#39;Riva&#x27; &quot;&#233;t&#xE9;&quot; "), "Bois & lin 'Riva' \"été\"");
});
