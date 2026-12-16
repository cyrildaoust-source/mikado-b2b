import test from "node:test";
import assert from "node:assert/strict";
import { numberedPage, pageSearch, pageWindow } from "../app/lib/pagination";
import { PAR_PAGE } from "../app/lib/voir-plus";

test("pagination : deux pages ne partagent aucune ligne, même après suppression", () => {
  const rows = Array.from({ length: 2 * PAR_PAGE + 3 }, (_, i) => i);
  const read = (n: number) => numberedPage(new URL("http://localhost/?comptes=" + n), "comptes", rows);
  assert.deepEqual([1, 2, 3].flatMap((n) => read(n).items), rows);
  assert.equal(read(3).items.length, 3);
  rows.splice(2 * PAR_PAGE);
  assert.equal(read(3).current, 2);
  assert.deepEqual(read(3).items, rows.slice(PAR_PAGE));
  assert.deepEqual(pageWindow(77, 0), { current: 1, count: 1, total: 0, offset: 0 });
});

test("pagination : les adresses incorrectes reviennent au début", () => {
  for (const n of [-1, 0, NaN, 1.5, Infinity, Number.MAX_SAFE_INTEGER + 1])
    assert.equal(pageWindow(n, 100).offset, 0);
});

test("pagination : un accès direct ouvre le bon compte et la navigation garde les filtres", () => {
  const rows = Array.from({ length: 3 * PAR_PAGE }, (_, i) => i);
  const url = new URL("http://localhost/?comptes=1&compte=52&statuts=3&q=ch%C3%AAne");
  const target = numberedPage(url, "comptes", rows, (id) => id === 52);
  assert.equal(target.current, 3);
  assert.ok(target.items.includes(52));
  const next = new URLSearchParams(pageSearch(url.search, "comptes", 2));
  assert.deepEqual(Object.fromEntries(next), { comptes: "2", statuts: "3", q: "chêne" });
  assert.equal(pageSearch("?archive=8&status=sent&marque=Muuto", "page", 2), "?status=sent&marque=Muuto&page=2");
});
