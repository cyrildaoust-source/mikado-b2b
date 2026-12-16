import { test } from "node:test";
import assert from "node:assert/strict";
import { nextQuoteSort, quoteListFilters, quoteListHref, QUOTE_SORTS } from "../app/domain/quote-list";

test("devis : le tri débute en ordre décroissant et s’inverse au second clic", () => {
  const { sort } = quoteListFilters(new URLSearchParams("tri=prix-asc"), false);
  assert.equal(sort, "date-desc");
  assert.equal(nextQuoteSort(sort, "date"), "date-asc");
  assert.equal(nextQuoteSort(sort, "montant"), "montant-desc");
  assert.equal(nextQuoteSort("montant-desc", "montant"), "montant-asc");
  assert.equal(nextQuoteSort("montant-asc", "montant"), "montant-desc");
  assert.equal(nextQuoteSort("montant-asc", "date"), "date-desc");
});

test("devis : trier conserve la recherche, la vue et le bureau, sans rejouer l’archivage", () => {
  const url = new URLSearchParams({ q: "Été & bois", status: "accepted", archi: "7", page: "3", archive: "11" });
  const filters = quoteListFilters(url, true);

  for (const sort of QUOTE_SORTS) {
    const href = quoteListHref({ ...filters, sort });
    const target = new URL(href, "https://example.test");
    assert.equal(target.pathname, "/app/devis");
    assert.equal(target.searchParams.has("page"), false);
    assert.equal(target.searchParams.has("archive"), false);
    assert.deepEqual(quoteListFilters(target.searchParams, true), { ...filters, sort });
  }
});

test("devis : les filtres réservés au compte Mikado ne changent pas la vue architecte", () => {
  const query = new URLSearchParams("status=unopened&archi=42");
  assert.equal(quoteListHref(quoteListFilters(query, false)), "/app/devis");
  assert.equal(quoteListHref(quoteListFilters(query, true)), "/app/devis?status=unopened&archi=42");
  assert.equal(quoteListFilters(new URLSearchParams("status=deleted"), false).filter, "archived");
  assert.equal(quoteListFilters(new URLSearchParams("status=constructor"), true).filter, "all");
  assert.equal(quoteListFilters(new URLSearchParams("archi=Infinity"), true).archi, null);
});
