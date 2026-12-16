import { PAR_PAGE } from "./voir-plus";

export function pageWindow(requested: number, total: number) {
  const count = Math.max(1, Math.ceil(total / PAR_PAGE));
  const current = Number.isSafeInteger(requested) ? Math.min(count, Math.max(1, requested)) : 1;

  return { current, count, total, offset: (current - 1) * PAR_PAGE };
}

export type PageInfo = ReturnType<typeof pageWindow> & { key: string };
export type NumberedPage<T> = PageInfo & { items: T[] };

// Un lien direct vers un compte prime sur la page sauvegardée dans l'adresse.
export function numberedPage<T>(url: URL, key: string, rows: T[], target?: (row: T) => boolean): NumberedPage<T> {
  const index = target ? rows.findIndex(target) : -1;
  const requested = index < 0 ? Number(url.searchParams.get(key)) : Math.floor(index / PAR_PAGE) + 1;
  const page = pageWindow(requested, rows.length);

  return { ...page, key, items: rows.slice(page.offset, page.offset + PAR_PAGE) };
}

export function pageSearch(search: string, key: string, current: number) {
  const params = new URLSearchParams(search);
  params.set(key, String(current));

  if (key === "comptes") params.delete("compte");
  if (key === "page") params.delete("archive");

  return "?" + params;
}
