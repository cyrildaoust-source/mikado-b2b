import { isOneOf } from "./one-of";

export const QUOTE_SORTS = ["date-desc", "date-asc", "montant-desc", "montant-asc"] as const;

export type QuoteSort = (typeof QUOTE_SORTS)[number];

export type QuoteColumn = "date" | "montant";

const views = ["all", "ongoing", "open", "sent", "accepted", "archived", "draft", "ready", "relance", "ordered"] as const;
const linkViews = ["unopened", "viewed"] as const;

export function quoteListFilters(params: URLSearchParams, admin: boolean) {
  const status = params.get("status");
  const sort = params.get("tri");
  const owner = Number(params.get("archi"));

  const filter = status === "deleted" ? "archived" :
    isOneOf(views, status) || (admin && isOneOf(linkViews, status)) ? status : "all";

  return {
    search: (params.get("q") || "").slice(0, 150),
    filter,
    sort: isOneOf(QUOTE_SORTS, sort) ? sort : "date-desc",
    archi: admin && Number.isSafeInteger(owner) && owner > 0 ? owner : null,
  } as const;
}

export function quoteListHref({ search, filter, sort, archi }: ReturnType<typeof quoteListFilters>) {
  const params = new URLSearchParams();

  if (search) params.set("q", search);

  if (filter !== "all") params.set("status", filter);

  if (archi) params.set("archi", String(archi));

  if (sort !== "date-desc") params.set("tri", sort);

  return params.size ? `/app/devis?${params}` : "/app/devis";
}

export function nextQuoteSort(sort: QuoteSort, column: QuoteColumn): QuoteSort {
  return sort === `${column}-desc` ? `${column}-asc` : `${column}-desc`;
}
