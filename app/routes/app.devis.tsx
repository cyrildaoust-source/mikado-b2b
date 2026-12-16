import { tidy } from "../domain/typography";
import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, Check, ChevronDown, LoaderCircle, Search } from "lucide-react";
import { useStableFilters } from "../components/useStableFilters";
import { useAideCourte } from "../components/useAideCourte";
import { useToast } from "../components/ui/Toast";
import {
  Form,
  Link,
  redirect,
  useLoaderData,
  useActionData,
  useNavigation,
  type LoaderFunctionArgs,
  type ActionFunctionArgs,
  useLocation,
  useFetcher,
} from "react-router";
import { canCreateQuotes, context, ownerScope, ownerWhere } from "../services/context.server";
import { listQuotes, createQuote } from "../services/quotes.server";
import db from "../db.server";
import {
  newQuote,
  readState,
  totals,
} from "../domain/quote";
import { commercialStatus } from "../domain/quote-status";
import { shopInfo } from "../services/shopify-api.server";
import { FOLLOW_UP_DAYS } from "../domain/dashboard";
import { pageTitle } from "../domain/brand";
import { linkState } from "../domain/journal";
import { LinkLine } from "../components/activity/Journal";
import { LINE_SEARCH_MIN, lineHits, mergeHits } from "../domain/line-search";
import { INTL, langOfMatches, translate } from "../i18n/core";
import { useT } from "../i18n/react";
import { VoirPlus } from "../components/VoirPlus";
import { pagesOf } from "../lib/voir-plus";
import { nextQuoteSort, quoteListFilters, quoteListHref, QUOTE_SORTS, type QuoteColumn } from "../domain/quote-list";
import { Badge } from "~/components/ui/badge";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "~/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table";
import { Input } from "~/components/ui/input";
import { NativeSelect } from "~/components/ui/native-select";
import { Button } from "~/components/ui/button";

export const meta = ({ matches }: { matches: { id?: string; data?: unknown }[] }) => [
  { title: pageTitle(translate(langOfMatches(matches), "Devis")) },
];
export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  const u = new URL(request.url);
  const admin = c.user?.role === "admin";
  const { search, filter, sort, archi } = quoteListFilters(u.searchParams, admin);
  const page = pagesOf(u.searchParams, "page");
  const scope = ownerScope(c) ?? archi;
  // Après « Archiver », retour sur la liste avec « Annuler » (constat 23,
  // 15/12/2026 ; la corbeille a disparu).
  const archivedId = Number(u.searchParams.get("archive")) || 0;
  const result = await listQuotes(c.shop, search, filter, page, scope, sort);
  const ids = result.quotes.map((q) => q.id);
  const [architects, sent, archived] = await Promise.all([
    admin
      ? db.user.findMany({
          where: { role: "architect", quotes: { some: { shop: c.shop } } },
          orderBy: { name: "asc" },
          select: { id: true, name: true },
        })
      : [],
    search.trim().length >= LINE_SEARCH_MIN
      ? db.revision.findMany({
          where: { quoteId: { in: ids }, publishedNumber: { not: null } },
          orderBy: { version: "desc" },
          select: { quoteId: true, publishedNumber: true, state: true },
        })
      : [],
    Number.isSafeInteger(archivedId) && archivedId > 0
      ? db.quote.findFirst({
          where: { id: archivedId, shop: c.shop, status: "archived", ...ownerWhere(ownerScope(c)) },
          select: { id: true, title: true, version: true, updatedAt: true },
        })
      : null,
  ]);
  const hitsOf = (q: (typeof result.quotes)[number]) => {
    if (search.trim().length < LINE_SEARCH_MIN) return null;
    const draft = readState(q.state);
    const lists = [
      draft ? lineHits(draft, search, "brouillon") : [],
      ...sent
        .filter((r) => r.quoteId === q.id)
        .map((r) => {
          const st = readState(r.state);
          return st ? lineHits(st, search, `R${r.publishedNumber}`) : [];
        }),
    ];
    const m = mergeHits(lists);
    return m.hits.length ? m : null;
  };
  return {
    ...result,
    quotes: result.quotes.map((q) => {
      const final = q.decisions[0]?.net;
      const state = final == null ? readState(q.state) : null;
      const unreadable = final == null && !state;
      return {
        ...q,
        owner: admin ? q.owner?.name ?? null : undefined,
        lineSearch: undefined,
        state: undefined,
        shares: undefined,
        link: linkState(q.shares),
        total: final ?? (state ? totals(state).total : null),
        final: final != null,
        unreadable,
        hits: hitsOf(q),
      };
    }),
    search,
    filter,
    archived: archived?.updatedAt.getTime() === Number(u.searchParams.get("archivedAt")) ? archived : null,
    archi,
    sort,
    architects,
    demo: c.demo,
    showOwner: admin,
    canQuote: canCreateQuotes(c),
  };
}
export async function action({ request }: ActionFunctionArgs) {
  const c = await context(request);
  if (!canCreateQuotes(c))
    return {
      error:
        "Le compte Mikado Deco ne crée pas de devis : connectez-vous avec un compte architecte.",
    };
  try {
    const shop = await shopInfo(c.admin);
    if (shop.currencyCode !== "EUR")
      return { error: "Cette version prend en charge les boutiques en EUR." };
    const q = await createQuote(
      c.shop,
      newQuote(shop.taxesIncluded),
      c.user?.id || null,
    );
    return redirect(`/app/quotes/${q.id}`);
  } catch {
    return {
      error:
        "Impossible de créer le devis. Vérifiez la connexion puis réessayez.",
    };
  }
}
export default function Quotes() {
  const { t, tx, parts, lang, money } = useT();
  const loaded = useLoaderData<typeof loader>();
  const { quotes, total, counts, pages, more, search, archived, architects, demo, showOwner, canQuote } = loaded;
  const result = useActionData<typeof action>();
  // Devis qui vient d'être archivé : message « Annuler » 10 s, puis
  // l'adresse perd ?archive pour qu'un rechargement ne le répète pas.
  const restorer = useFetcher<{ ok?: string; error?: string; vars?: Record<string, string> }>();
  const toast = useToast();
  useEffect(() => {
    if (!archived) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("archive");
    url.searchParams.delete("archivedAt");
    window.history.replaceState(window.history.state, "", url);
    toast(t("Devis « {v1} » archivé.", { v1: archived.title || t("Sans titre") }), () =>
      restorer.submit(
        { intent: "unarchive", undo: "1", version: String(archived.version), updatedAt: String(archived.updatedAt.getTime()) },
        { method: "post", action: `/app/quotes/${archived.id}` },
      ),
    );
  }, [archived?.id]);
  useEffect(() => {
    if (restorer.state !== "idle" || !restorer.data) return;
    toast(restorer.data.error ? t(restorer.data.error, restorer.data.vars) : t("Devis restauré."));
  }, [restorer.state, restorer.data]);
  // Recherche et filtre s'appliquent seuls, sans bouton Rechercher.
  const { page, apply } = useStableFilters();
  const navigation = useNavigation();
  const base = useLocation().pathname;
  const busy = navigation.state === "loading" && navigation.location.pathname === base;

  const { filter, sort, archi } = busy
    ? quoteListFilters(new URLSearchParams(navigation.location.search), showOwner)
    : loaded;

  const [query, setQuery] = useState(search);
  const searchInput = useRef<HTMLInputElement>(null);
  const prompts = [t("Projet, client, n°, référence, marque"), t("Projet, client…"), t("Rechercher…")];
  useAideCourte(searchInput, prompts);

  useEffect(() => {
    if (document.activeElement !== searchInput.current) setQuery(search);
  }, [search]);

  const current = { search: query, filter, sort, archi };

  const views = [
    ["all", t("Tous"), t("Tous les devis actifs")],
    ["open", t("Ouverts"), t("Ouverts · non envoyés")],
    ["sent", t("Envoyés")],
    ["accepted", t("Acceptés"), t("Acceptés ou commandés")],
    ["archived", t("Archivés")],
  ] as const;

  const secondary = [
    ["draft", t("Brouillons et modifications")],
    ["ready", t("Prêts à envoyer · non envoyés")],
    ...(showOwner ? [
      ["unopened", t("Lien jamais ouvert par le client")],
      ["viewed", t("Lien ouvert · pas encore accepté")],
    ] as const : []),
    ["relance", t("À relancer · {FOLLOW_UP_DAYS} jours sans réponse", { FOLLOW_UP_DAYS })],
    ["ordered", t("Commandes créées")],
  ] as const;

  const activeSecondary = secondary.find(([key]) => key === filter);
  const sortField = sort.startsWith("date") ? t("Date") : t("Total HTVA");

  const sortLabels = {
    "date-desc": t("Plus récents d’abord"),
    "date-asc": t("Plus anciens d’abord"),
    "montant-desc": t("Total HTVA décroissant"),
    "montant-asc": t("Total HTVA croissant"),
  };

  function sortHeader(column: QuoteColumn, label: string) {
    const active = sort.startsWith(column);
    const asc = sort.endsWith("asc");
    const Arrow = active ? (asc ? ArrowUp : ArrowDown) : ArrowUpDown;
    const next = nextQuoteSort(sort, column);

    return (
      <TableHead scope="col" className="text-right text-xs" aria-sort={active ? (asc ? "ascending" : "descending") : undefined}>
        <Link
          to={quoteListHref({ ...current, sort: next })}
          replace
          preventScrollReset
          title={sortLabels[next]}
          className="inline-flex min-h-9 items-center gap-1 rounded-sm text-inherit no-underline hover:text-primary focus-visible:ring-2 focus-visible:ring-inset"
        >
          {label}
          <Arrow aria-hidden="true" className={active ? "size-3.5 text-primary" : "size-3.5 text-muted-foreground"} />
        </Link>
      </TableHead>
    );
  }

  return (
    <main ref={page} className="workspace devis-page">
      <header className="list-header">
        <div>
          <h1>{showOwner ? t("Devis") : t("Mes devis")}</h1>
        </div>
      </header>
      {demo && <p className="demo-ribbon">{t("Démonstration · données fictives")}</p>}
      {result?.error && (
        <p role="alert" className="error">
          {t(result.error)}
        </p>
      )}
      <div className="list-card">
        <nav className="mb-3 flex flex-wrap items-center gap-1" aria-label={t("Statut du devis")}>
          {views.map(([key, label, title]) => (
            <Button asChild key={key} variant={filter === key ? "secondary" : "ghost"} size="sm"
              className="h-9 gap-1 border-transparent px-2 text-xs shadow-none aria-[current=page]:bg-primary/10 aria-[current=page]:font-semibold aria-[current=page]:text-primary sm:gap-1.5 sm:px-2.5 sm:text-sm">
              <Link
                to={quoteListHref({ ...current, filter: key })}
                preventScrollReset
                aria-current={filter === key ? "page" : undefined}
                title={title}
              >
                {label}
                <span className="text-xs tabular-nums">{counts[key]}</span>
              </Link>
            </Button>
          ))}
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <Button variant={activeSecondary ? "secondary" : "ghost"} size="sm" data-active={activeSecondary ? "" : undefined}
                className="h-auto min-h-9 max-w-full gap-1 border-transparent py-1 text-xs shadow-none data-active:bg-primary/10 data-active:font-semibold data-active:text-primary sm:text-sm">
                {activeSecondary?.[1] ?? (
                  <>
                    <span className="sm:hidden">{t("Plus")}</span>
                    <span className="hidden sm:block">{t("Autres statuts")}</span>
                  </>
                )}
                {activeSecondary && !busy && <span className="text-xs tabular-nums">{total}</span>}
                <ChevronDown aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {secondary.map(([key, label]) => (
                <DropdownMenuItem key={key} asChild>
                  <Link
                    to={quoteListHref({ ...current, filter: key })}
                    aria-current={filter === key ? "page" : undefined}
                    preventScrollReset
                  >
                    {label}
                    {filter === key && <Check className="ml-auto" aria-hidden="true" />}
                  </Link>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </nav>
        <Form
          method="get"
          role="search"
          className="list-toolbar"
          onSubmit={(event) => {
            event.preventDefault();
            apply(event.currentTarget);
          }}
        >
          {filter !== "all" && <input type="hidden" name="status" value={filter} />}
          {sort !== "date-desc" && <input type="hidden" name="tri" value={sort} />}
          <div className="relative min-w-0 flex-1 max-w-90">
            <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground" role="status">
              {busy ? (
                <>
                  <LoaderCircle aria-hidden="true" className="size-4 text-primary motion-safe:animate-spin" />
                  <span className="sr-only">{t("Chargement…")}</span>
                </>
              ) : <Search aria-hidden="true" className="size-4" />}
            </span>
            <Input
              ref={searchInput}
              type="search"
              className="border-transparent pl-9 shadow-none"
              onChange={(e) => {
                setQuery(e.currentTarget.value);
                apply(e.currentTarget.form, 250);
              }}
              name="q"
              maxLength={150}
              aria-label={t("Rechercher un devis")}
              placeholder={prompts[0]}
              value={query}
            />
          </div>
          <div className="devis-mobile-sort">
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <Button type="button" variant="ghost" title={sortLabels[sort]}>
                  <span className="sr-only">{t("Trier les devis")}</span>
                  {sortField}
                  {sort.endsWith("asc") ? <ArrowUp aria-hidden="true" /> : <ArrowDown aria-hidden="true" />}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {QUOTE_SORTS.map((choice) => (
                  <DropdownMenuItem key={choice} asChild>
                    <Link
                      to={quoteListHref({ ...current, sort: choice })}
                      replace
                      preventScrollReset
                      aria-current={sort === choice ? "true" : undefined}
                    >
                      {sortLabels[choice]}
                      {sort === choice && <Check className="ml-auto" aria-hidden="true" />}
                    </Link>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          {showOwner && architects.length > 0 && (
            <div className="devis-owner min-w-0">
              <NativeSelect
                name="archi"
                className="border-transparent shadow-none"
                aria-label={t("Architecte")}
                defaultValue={archi ?? ""}
                onChange={(e) => apply(e.currentTarget.form)}
              >
                <option value="">{t("Tous les architectes")}</option>
                {architects.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </NativeSelect>
            </div>
          )}
          <noscript>
            <Button variant="secondary">{t("Rechercher")}</Button>
          </noscript>
        </Form>
        {quotes.length ? (
          <Table className="quote-table devis-list [&_td]:border-0 max-sm:[&_td]:px-0 max-sm:[&_td]:py-1" aria-busy={busy}>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead scope="col" className="pl-0 text-xs">{t("Projet")}</TableHead>
                <TableHead scope="col" className="text-xs">{showOwner ? t("Client · architecte") : t("Client")}</TableHead>
                <TableHead scope="col" className="text-xs">{showOwner ? t("Statut · lien client") : t("Statut")}</TableHead>
                {sortHeader("montant", t("Total HTVA"))}
                {sortHeader("date", t("Dernière activité"))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {quotes.map((q) => (
                <TableRow key={q.id} className="border-border/50">
                  <TableCell className="pl-0 whitespace-normal">
                    <Link to={`/app/quotes/${q.id}`} className="no-underline hover:underline" title={tidy(q.title)} data-coupe-admise="nom entier dans le devis">
                      {tidy(q.title)}
                    </Link>
                    <small>{q.number}</small>
                    {q.hits && (
                      <ul className="line-hits">
                        {q.hits.hits.map((h) => (
                          <li key={`${h.piece}-${h.name}-${h.sku}`}>
                            {h.name}
                            {h.sku && ` (${h.sku})`} · {h.piece} · {h.versions.join(", ")}
                          </li>
                        ))}
                        {q.hits.more > 0 && <li>{(q.hits.more > 1 ? tx("et {more} autres lignes", { more: q.hits.more }) : tx("et {more} autre ligne", { more: q.hits.more }))}</li>}
                      </ul>
                    )}
                  </TableCell>
                  <TableCell className="whitespace-normal">
                    {q.customer || t("Client à choisir")}
                    {showOwner && q.owner && <small>{q.owner}</small>}
                  </TableCell>
                  <TableCell className="whitespace-normal">
                    <Badge
                      variant="secondary"
                      className={
                        /^(Prêt|Accepté|Commandé|Contresigné|Facturé)/.test(commercialStatus(q))
                          ? "rounded-md whitespace-normal bg-(--ok-bg) text-(--ok)"
                          : "rounded-md whitespace-normal"
                      }
                    >
                      {parts(commercialStatus(q))}
                    </Badge>
                    {showOwner && <LinkLine link={q.link} />}
                  </TableCell>
                  <TableCell className="text-right tabular-nums" title={q.final ? t("Vente finale acceptée") : undefined}>
                    {q.total === null ? (
                      <small className="danger-text">{t("Données illisibles, à réparer")}</small>
                    ) : (
                      money(q.total)
                    )}
                    {q.final && <span className="sr-only">{t("Vente finale acceptée")}</span>}
                  </TableCell>
                  <TableCell className="text-right text-xs text-muted-foreground tabular-nums md:text-sm md:text-foreground">{new Date(q.updatedAt).toLocaleDateString(INTL[lang])}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <EmptyList filters={{ search, filter, sort, archi }} canQuote={canQuote} />
        )}
        {total > 0 && (
          <VoirPlus page={{ items: quotes, key: "page", pages, more, total }} />
        )}
      </div>
    </main>
  );
}

// Constat 15 : un état vide tient en une phrase et un bouton.
const EMPTY: ReadonlyMap<string, string> = new Map(Object.entries({
  open: "Aucun devis ouvert.",
  relance: "Aucun devis à relancer.",
  accepted: "Aucun devis accepté.",
  draft: "Aucun brouillon.",
  ready: "Aucun devis prêt à envoyer.",
  sent: "Aucun devis envoyé.",
  unopened: "Aucun lien en attente.",
  viewed: "Aucun lien ouvert en attente.",
  ordered: "Aucune commande.",
  archived: "Aucun devis archivé.",
}));

function EmptyList({
  filters,
  canQuote,
}: {
  filters: ReturnType<typeof quoteListFilters>;
  canQuote: boolean;
}) {
  const { t, tx } = useT();
  const { search, filter } = filters;
  if (search)
    return (
      <div className="empty-state">
        <h2>{tx("Aucun devis pour « {search} »", { search })}</h2>
        <p>{t("Essayez un client ou une référence.")}</p>
        <Button asChild variant="secondary">
          <Link to={quoteListHref({ ...filters, search: "" })}>{t("Effacer la recherche")}</Link>
        </Button>
      </div>
    );
  if (filter !== "all") {
    return (
      <div className="empty-state">
        <p>{t(EMPTY.get(filter) || "Aucun devis.")}</p>
        <Button asChild variant="secondary">
          <Link to={quoteListHref({ ...filters, filter: "all" })}>{t("Voir tous les devis")}</Link>
        </Button>
      </div>
    );
  }
  if (!canQuote)
    return (
      <div className="empty-state">
        <p>{t("Aucun devis pour l’instant.")}</p>
      </div>
    );
  return (
    <div className="empty-state">
      <p>{t("Aucun devis pour l’instant.")}</p>
      <Form method="post">
        <Button>{t("Nouveau devis")}</Button>
      </Form>
    </div>
  );
}
