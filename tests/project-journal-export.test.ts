import test from "node:test";
import assert from "node:assert/strict";
import { load } from "cheerio";
import JSZip from "jszip";
import PptxGenJS from "pptxgenjs";
import { JOURNAL_CHANGES, type JournalEntry } from "../app/domain/project-journal";
import { addJournalSlides, journalDocx, journalHtml } from "../app/services/project-journal-export.server";

const entries: JournalEntry[] = Array.from({ length: 6 }, (_, index) => ({
  id: `journal-${index}`,
  number: index + 1,
  title: `Esquisse ${index + 1} & <salon>`,
  changes: index === 0 ? "" : "É".repeat(JOURNAL_CHANGES - 3) + "fin",
  pages: ["Salon", "Cuisine"],
  createdAt: "2026-12-17T23:15:00Z",
}));

test("journal vide ou planche isolée, aucune page ajoutée", (t) => {
  for (const journal of [undefined, { entries: [] }]) {
    assert.equal(journalHtml(journal), "");
    assert.equal(journalDocx(journal, 15398), "");
    const pptx = new PptxGenJS();
    const append = t.mock.method(pptx, "addSlide");
    addJournalSlides(pptx, journal);
    assert.equal(append.mock.callCount(), 0);
  }
});

test("PDF, Word et PowerPoint conservent les textes, les dates locales et l’ordre des révisions", async () => {
  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_WIDE";
  addJournalSlides(pptx, { entries });
  const zip = await JSZip.loadAsync(await pptx.write({ outputType: "nodebuffer" }));
  const slides = await Promise.all(zip.file(/^ppt\/slides\/slide\d+\.xml$/).map((s) => s.async("string")));
  const html = load(journalHtml({ entries }));
  const word = load(journalDocx({ entries }, 15398), { xml: true });
  const deck = load(slides.join(""), { xml: true });
  assert.equal(html("script, salon").length, 0);
  assert.equal(html("section.page").length, 2);
  assert.equal(word("w\\:pageBreakBefore").length, 1);
  assert.equal(slides.length, 2);
  for (const tables of [html("table"), word("w\\:tbl"), deck("a\\:tbl")]) {
    assert.equal(tables.length, 2);
    const first = tables.first().text();
    const last = tables.last().text();
    assert.match(first, /01\s+Esquisse 1 & <salon>\s*18\/12\/2026\s*—\s*2/);
    assert.match(first, /05\s+Esquisse 5/);
    assert.doesNotMatch(first, /Esquisse 6/);
    assert.match(last, /06\s+Esquisse 6/);
    assert.ok(last.includes(entries[5].changes));
  }
});
