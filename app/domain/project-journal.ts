import { projectPages, roomOf, type Board, type BoardSection } from "./moodboard";

export type JournalEntry = {
  id: string;
  number: number;
  title: string;
  changes: string;
  createdAt: string;
  /** Titres des planches dans l'ordre de la présentation au jour de l'étape. */
  pages: string[];
};

export const JOURNAL_TITLE = 60;
export const JOURNAL_CHANGES = 180;

export function journalTitleKey(title: string) {
  return title.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase();
}

const date = new Intl.DateTimeFormat("fr-BE", {
  timeZone: "Europe/Brussels", day: "2-digit", month: "2-digit", year: "numeric",
});

export function journalDate(iso: string) {
  return date.format(new Date(iso));
}

export function journalPages(entries: JournalEntry[]) {
  const pages: JournalEntry[][] = [];
  for (let i = 0; i < entries.length; i += 5) pages.push(entries.slice(i, i + 5));
  return pages;
}

/** Même sélection et même numérotation dans le journal, le diaporama et les exports. */
export function namedBoards(boards: Board[], sections: Pick<BoardSection, "key" | "title">[]) {
  const titles = new Map(sections.map((s) => [s.key, s.title]));
  const pages = projectPages(boards, [...titles.keys()]).filter((b) => b.itemsBackToFront.length);
  const counts = new Map<string, number>();
  for (const b of pages) counts.set(roomOf(b), (counts.get(roomOf(b)) ?? 0) + 1);
  const position = new Map<string, number>();
  return pages.map((board) => {
    const room = roomOf(board);
    const title = titles.get(room) ?? "";
    const n = (position.get(room) ?? 0) + 1;
    position.set(room, n);
    const total = counts.get(room) ?? 1;
    return { board, title: total > 1 ? `${title} · ${n}/${total}` : title };
  });
}
