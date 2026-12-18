import test from "node:test";
import assert from "node:assert/strict";
import { load } from "cheerio";
import JSZip from "jszip";
import PptxGenJS from "pptxgenjs";
import { JOURNAL_CHANGES, type JournalEntry } from "../app/domain/project-journal";
import { addJournalSlides, journalDocx, journalForExport, journalHtml } from "../app/services/project-journal-export.server";

const entries: JournalEntry[] = Array.from({ length: 6 }, (_, index) => ({
  id: `journal-${index}`,
  number: index + 1,
  title: `Esquisse 0${index + 1} & <salon>`,
  changes: index === 0 ? "" : "É".repeat(JOURNAL_CHANGES - 3) + "fin",
  pages: ["Salon", "Cuisine"],
  createdAt: "2026-12-17T23:15:00Z",
}));

test("sans sélection explicite ou pour une planche isolée, aucun historique n’est chargé", async (t) => {
  const list = t.mock.fn(async () => entries);
  for (const format of ["pdf", "docx", "pptx", "png"]) {
    const params = new URLSearchParams({ format });
    assert.equal(await journalForExport(params, list), undefined);
    params.set("journalThrough", entries[0].id);
    if (format !== "png") params.set("board", "salon");
    assert.equal(await journalForExport(params, list), undefined);
  }
  assert.equal(list.mock.callCount(), 0);
});

test("une étape ajoutée dans un autre onglet après l’aperçu ne part pas au client", async () => {
  for (const format of ["pdf", "docx", "pptx"]) {
    const params = new URLSearchParams({ format, journalThrough: entries[4].id });
    const journal = await journalForExport(params, async () => entries, "nl");
    assert.deepEqual(journal, { entries: entries.slice(0, 5), lang: "nl" });
    assert.doesNotMatch(journalHtml(journal), /Esquisse 06/);
  }
});

test("une étape absente du devis ou une sélection ambiguë interrompt l’export en 409", async () => {
  for (const ids of [[""], ["autre-devis"], [entries[0].id, entries[1].id]]) {
    const params = new URLSearchParams({ format: "pdf" });
    for (const id of ids) params.append("journalThrough", id);
    await assert.rejects(journalForExport(params, async () => entries), (e: unknown) =>
      e instanceof Response && e.status === 409 && e.headers.get("content-type") === "application/json",
    );
  }
});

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
  const params = new URLSearchParams({ format: "pptx", journalThrough: entries[5].id });
  const journal = await journalForExport(params, async () => entries);
  addJournalSlides(pptx, journal);
  const zip = await JSZip.loadAsync(await pptx.write({ outputType: "nodebuffer" }));
  const slides = await Promise.all(zip.file(/^ppt\/slides\/slide\d+\.xml$/).map((s) => s.async("string")));
  const html = load(journalHtml(journal));
  const word = load(journalDocx(journal, 15398), { xml: true });
  const deck = load(slides.join(""), { xml: true });
  assert.equal(html("script, salon").length, 0);
  assert.equal(html("section.page").length, 2);
  assert.equal(word("w\\:pageBreakBefore").length, 1);
  assert.equal(slides.length, 2);
  for (const tables of [html("table"), word("w\\:tbl"), deck("a\\:tbl")]) {
    assert.equal(tables.length, 2);
    const first = tables.first().text();
    const last = tables.last().text();
    assert.match(first, /Esquisse 01 & <salon>\s*18\/12\/2026\s*—\s*2/);
    assert.match(first, /Esquisse 05/);
    assert.doesNotMatch(first, /Esquisse 06/);
    assert.match(last, /Esquisse 06/);
    assert.doesNotMatch(first + last, /0\d\s+Esquisse/);
    assert.ok(last.includes(entries[5].changes));
  }
});
