import { escapeUTF8 } from "entities";
import type PptxGenJS from "pptxgenjs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { JournalTable } from "../components/moodboard/JournalDocument";
import { jeton } from "../design/jetons";
import { journalDate, journalPages, type JournalEntry } from "../domain/project-journal";
import { translator, type Lang } from "../i18n/core";

export type JournalExport = { entries: JournalEntry[]; lang?: Lang };

/** N'inclure que le journal choisi, jusqu'à la dernière étape vue à l'écran. */
export async function journalForExport(
  params: URLSearchParams,
  list: () => Promise<JournalEntry[]>,
  lang?: Lang,
): Promise<JournalExport | undefined> {
  if (params.has("board") || params.get("format") === "png") return;
  const through = params.getAll("journalThrough");
  if (!through.length) return;
  const entries = through.length === 1 && through[0] ? await list() : [];
  const last = entries.findIndex((entry) => entry.id === through[0]);
  if (last < 0)
    throw Response.json({ error: "Le journal a changé. Rechargez la page." }, { status: 409 });
  return { entries: entries.slice(0, last + 1), lang };
}

/** Le PDF reprend chaque écran du diaporama. Les cellules restent sélectionnables. */
export function journalHtml(journal?: JournalExport) {
  if (!journal?.entries.length) return "";
  const t = translator(journal.lang ?? "fr");
  return journalPages(journal.entries)
    .map((entries) => renderToStaticMarkup(
      createElement("section", { className: "page" }, createElement(JournalTable, { entries, t })),
    ))
    .join("");
}

// Word et PowerPoint conservent de vrais tableaux modifiables. Les sauts
// multiples et caractères de contrôle ne doivent pas invalider le XML.
const clean = (s: string) => s.replace(/[\s\p{Cc}\p{Cs}\uFFFE\uFFFF]+/gu, " ").trim();
const columns = [0.26, 0.13, 0.49, 0.12];
const ink = jeton("--pres-encre").slice(1);
const muted = jeton("--pres-encre-2").slice(1);
const paper = jeton("--papier-mikado-pro").slice(1);
const blue = jeton("--bleu-mikado-pro").slice(1);
const rule = jeton("--pres-trait").slice(1);

// Une suite de références sans espaces peut occuper sept lignes dans la cellule.
const dense = (value: string) => value.length > 120 && /\S{16}/u.test(value);

function officePages(journal?: JournalExport) {
  if (!journal?.entries.length) return [];
  const t = translator(journal.lang ?? "fr");
  return journalPages(journal.entries).map((page) => ({
    title: t("Journal du projet"),
    caption: t("Tableau des révisions"),
    rows: [
      [t("Étape"), t("Date"), t("Modifications"), t("Planches")],
      ...page.map((entry) => [
        clean(entry.title),
        journalDate(entry.createdAt),
        clean(entry.changes) || "—",
        String(entry.pages.length),
      ]),
    ],
  }));
}

export function addJournalSlides(pptx: PptxGenJS, journal?: JournalExport) {
  for (const { title, caption, rows } of officePages(journal)) {
    const slide = pptx.addSlide();
    const text = { x: 0.6, w: 12.13, fontFace: "Arial", color: ink, margin: 0 };
    slide.background = { color: paper };
    slide.addText(title, { ...text, y: 0.32, h: 0.48, fontSize: 28, bold: true });
    slide.addText(caption, { ...text, y: 0.86, h: 0.28, fontSize: 14, color: muted });
    slide.addTable(
      rows.map((row, i) => row.map((value, j): PptxGenJS.TableCell => ({
        text: value,
        options: {
          align: j === 3 ? "right" : "left",
          bold: j === 0 || !i,
          color: i ? ink : blue,
          fontSize: dense(value) ? 8.5 : 11,
        },
      }))),
      {
        ...text,
        y: 1.36,
        objectName: caption,
        autoPage: false,
        rowH: rows.map((_, i) => (i ? 1 : 0.4)),
        colW: columns.map((ratio) => ratio * text.w),
        fill: { color: paper },
        valign: "middle",
        margin: [0.03, 0.1, 0.03, 0.1],
        border: [{ type: "none" }, { type: "none" }, { pt: 0.6, color: rule }, { type: "none" }],
      },
    );
  }
}

export function journalDocx(journal: JournalExport | undefined, width: number) {
  const widths = columns.map((ratio) => Math.round(width * ratio));
  const grid = widths.map((w) => `<w:gridCol w:w="${w}"/>`).join("");
  const font = '<w:rFonts w:ascii="Arial" w:hAnsi="Arial"/>';
  return officePages(journal).map(({ title, caption, rows }, index) => {
    const body = rows.map((row, i) => {
      const cells = row.map((value, j) =>
        `<w:tc><w:tcPr><w:tcW w:w="${widths[j]}" w:type="dxa"/>` +
        `<w:tcBorders><w:bottom w:val="single" w:sz="5" w:color="${rule}"/></w:tcBorders>` +
        `${i ? "" : `<w:shd w:fill="${paper}"/>`}<w:vAlign w:val="center"/></w:tcPr>` +
        `<w:p><w:pPr><w:spacing w:before="80" w:after="80"/>${j === 3 ? '<w:jc w:val="right"/>' : ""}</w:pPr>` +
        `<w:r><w:rPr>${font}${j && i ? "" : "<w:b/>"}<w:color w:val="${i ? ink : blue}"/><w:sz w:val="${dense(value) ? 17 : 20}"/></w:rPr>` +
        `<w:t xml:space="preserve">${escapeUTF8(value)}</w:t></w:r></w:p></w:tc>`,
      ).join("");
      return `<w:tr><w:trPr><w:cantSplit/><w:trHeight w:val="${i ? 1250 : 550}"/>${i ? "" : "<w:tblHeader/>"}</w:trPr>${cells}</w:tr>`;
    }).join("");
    return `<w:p><w:pPr>${index ? "<w:pageBreakBefore/>" : ""}<w:spacing w:after="110"/></w:pPr>` +
      `<w:r><w:rPr>${font}<w:b/><w:color w:val="${ink}"/><w:sz w:val="48"/></w:rPr><w:t>${escapeUTF8(title)}</w:t></w:r></w:p>` +
      `<w:p><w:pPr><w:spacing w:after="320"/></w:pPr>` +
      `<w:r><w:rPr>${font}<w:color w:val="${muted}"/><w:sz w:val="26"/></w:rPr><w:t>${escapeUTF8(caption)}</w:t></w:r></w:p>` +
      `<w:tbl><w:tblPr><w:tblW w:w="${width}" w:type="dxa"/><w:tblLayout w:type="fixed"/></w:tblPr>` +
      `<w:tblGrid>${grid}</w:tblGrid>${body}</w:tbl>`;
  }).join("");
}
