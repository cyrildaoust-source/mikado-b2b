import { SearchField } from "~/components/ui/search-field";
import { EmptyState } from "~/components/ui/empty";
import { FileText, SearchX } from "lucide-react";
import { formatDate } from "~/lib/dates";
import { DateListe } from "~/components/DateListe";
import { StatusBadge, statusOf } from "~/components/StatusBadge";
import { DateInput } from "~/components/ui/date-input";
import { tidy } from "../domain/typography";
import { useEffect, useRef, useState } from "react";
import { useAutoDismiss } from "../components/useAutoDismiss";
import {
  Form,
  Link,
  redirect,
  useLoaderData,
  useActionData,
  useNavigation,
  useSubmit,
  type LoaderFunctionArgs,
  type ActionFunctionArgs,
  useLocation,
  useFetcher,
} from "react-router";
import { canCreateQuotes, context, ownerScope, ownerWhere } from "../services/context.server";
import { listQuotes, createQuote, countQuoteViews, type QuoteListOptions } from "../services/quotes.server";
import { readSort, sortValue, SortHeader, SortSheet, type SortColumn } from "../components/lists/Sort";

/** Colonnes triables de la liste des devis (relecture 2, défaut 8). */
const QUOTE_SORTS: SortColumn[] = [
  { key: "projet", label: "Projet", kind: "text" },
  { key: "client", label: "Client", kind: "text" },
  // Statut : dans l'ordre des étapes (Brouillon → Payé), pas alphabétique (relecture 3, défaut 30).
  { key: "statut", label: "Statut", kind: "step" },
  // Base nommée : ce que paie le client (relecture 3, défaut 1).
  { key: "montant", label: "Prix public HTVA", kind: "amount" },
  { key: "date", label: "Modifié", kind: "date" },
];
const QUOTE_SORT_KEYS = QUOTE_SORTS.map((c) => c.key);
import { FilterChips, ViewTabs, type Chip, type ViewTab } from "../components/lists/Filters";
import db from "../db.server";
import {
  newQuote,
  readState,
  totals,
  money,
  commercialStatus,
} from "../domain/quote";
import { shopInfo } from "../services/shopify-api.server";
import { FOLLOW_UP_DAYS } from "../domain/dashboard";
import { pageTitle } from "../domain/brand";
import { linkState } from "../domain/journal";
import { LinkLine } from "../components/activity/Journal";
import { lineHits, mergeHits } from "../domain/line-search";
import { langOfMatches, translate } from "../i18n/core";
import { useT } from "../i18n/react";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "~/components/ui/table";

export const meta = ({ matches }: { matches: { id?: string; data?: unknown }[] }) => [
  { title: pageTitle(translate(langOfMatches(matches), "Devis")) },
];
export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request),
    u = new URL(request.url),
    search = (u.searchParams.get("q") || "").slice(0, 150),
    filter = u.searchParams.get("status") || "all",
    page = Math.max(1, parseInt(u.searchParams.get("page") || "1") || 1);
  const admin = c.user?.role === "admin";
  // Mikado Deco filtre par architecte ; un architecte ne voit que les siens.
  const picked = Number(u.searchParams.get("archi")) || null;
  const scope = ownerScope(c) ?? (admin ? picked : null);
  // Après « Supprimer », retour sur la liste (Cyril, 12/12/2026 : la corbeille
  // s'ouvrait à la place) avec un bandeau « Annuler ».
  const trashedId = Number(u.searchParams.get("supprime")) || 0;
  // Tri et filtres dans l'adresse (audit du 14/12/2026, constats 5 et 6).
  const euros = (k: string) => {
    const raw = (u.searchParams.get(k) || "").replace(/\s/g, "").replace(",", ".");
    const n = raw ? Number(raw) : NaN;
    return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
  };
  const day = (k: string) => {
    const v = u.searchParams.get(k) || "";
    return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
  };
  const sort = readSort(u.searchParams.get("tri"), undefined, QUOTE_SORT_KEYS);
  const opts: QuoteListOptions = {
    sort: sortValue(sort) as QuoteListOptions["sort"],
    min: euros("min"),
    max: euros("max"),
    from: day("du"),
    to: day("au"),
  };
  const [result, counts] = await Promise.all([
    listQuotes(c.shop, search, filter, page, scope, opts),
    // Compteurs des vues avec la recherche : chaque onglet dit combien de
    // devis répondent dans sa vue (relecture 6, défaut 4).
    countQuoteViews(c.shop, search, scope, opts),
  ]);
  // Recherche sans résultat dans la vue : les autres vues qui en ont
  // (relecture 5, défaut 5, W9 Eventbrite), pour proposer celle qui répond.
  const elsewhere = search.trim() && result.quotes.length === 0 && page === 1 ? counts : null;
  // Lectures indépendantes une fois la page de devis connue : ensemble.
  const ids = result.quotes.map((q) => q.id);
  const [architects, decided, sent, trashed] = await Promise.all([
    admin
      ? db.user.findMany({
          where: { role: "architect", quotes: { some: { shop: c.shop } } },
          orderBy: { name: "asc" },
          select: { id: true, name: true },
        })
      : [],
    // Constat 32 : un devis accepté affiche la vente finale du client, pas
    // l'offre initiale ni le coût pro.
    db.quoteDecision.findMany({
      where: { quoteId: { in: ids }, status: { notIn: ["reopened", "cancelled"] } },
      select: { quoteId: true, net: true },
    }),
    // Constat 58 : pièce et version où la référence cherchée apparaît. Seuls
    // les devis déjà autorisés de la page sont lus.
    search.trim().length >= 2
      ? db.revision.findMany({
          where: { quoteId: { in: ids }, publishedNumber: { not: null } },
          orderBy: { version: "desc" },
          select: { quoteId: true, publishedNumber: true, state: true },
        })
      : [],
    Number.isSafeInteger(trashedId) && trashedId > 0
      ? db.quote.findFirst({
          where: { id: trashedId, shop: c.shop, status: "deleted", ...ownerWhere(ownerScope(c)) },
          select: { id: true, title: true, version: true },
        })
      : null,
  ]);
  const finals = new Map(decided.map((d) => [d.quoteId, d.net]));
  const hitsOf = (q: (typeof result.quotes)[number]) => {
    if (search.trim().length < 2) return null;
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
  const now = new Date();
  return {
    ...result,
    // Constat 70 : un devis illisible reste dans la liste, marqué, sans
    // montant inventé ; les autres s'affichent normalement.
    quotes: result.quotes.map((q) => {
      const state = finals.has(q.id) ? null : readState(q.state);
      const unreadable = !finals.has(q.id) && !state;
      return {
        ...q,
        owner: q.owner?.name ?? null,
        state: undefined,
        shares: undefined,
        link: linkState(q.shares),
        total: finals.get(q.id) ?? (state ? totals(state).total : null),
        // Contresignature en retard : même règle qu'À facturer et que la vue
        // « late » (relecture 3, défaut 16).
        late: lateSince(q, now),
        final: finals.has(q.id),
        unreadable,
        hits: hitsOf(q),
      };
    }),
    search,
    filter,
    counts,
    elsewhere,
    trashed,
    archi: admin ? picked : null,
    architects,
    demo: c.demo,
    // Compte Mikado Deco : l'architecte sous le client, pas de création.
    showOwner: c.user?.role === "admin",
    canQuote: canCreateQuotes(c),
  };
}
/** Échéance dépassée d'un accord du client pas encore contresigné, sinon null. */
function lateSince(
  q: { status: string; decisions?: { direct: boolean; status?: string; deadline?: Date | null }[] },
  now: Date,
) {
  const d = q.decisions?.[0];
  if (q.status !== "accepted" || !d || d.direct || d.status !== "accepted" || !d.deadline) return null;
  return d.deadline <= now ? d.deadline.toISOString() : null;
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
  const { t, tx, parts } = useT();
  const { quotes, total, page, pages, search, filter, counts, elsewhere, trashed, archi, architects, showOwner, canQuote } =
      useLoaderData<typeof loader>(),
    result = useActionData<typeof action>();
  // Devis qui vient d'être supprimé : bandeau « Annuler » 10 s, puis
  // l'adresse perd ?supprime pour qu'un rechargement ne le rouvre pas.
  const restorer = useFetcher<{ ok?: string; error?: string }>();
  const [gone, setGone] = useState(trashed);
  useEffect(() => {
    if (trashed) setGone(trashed);
  }, [trashed?.id]);
  useEffect(() => {
    if (!trashed) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("supprime");
    window.history.replaceState(window.history.state, "", url);
  }, [trashed?.id]);
  const restored = restorer.state === "idle" && restorer.data?.ok;
  const trashPause = useAutoDismiss(
    gone && restorer.state === "idle" ? (restorer.data ?? gone) : null,
    () => setGone(null),
  );
  // Recherche et filtre s'appliquent seuls, sans bouton Rechercher.
  const submit = useSubmit();
  const navigation = useNavigation();
  // /app/devis dans l'outil pro ; /app dans l'admin Shopify, où l'accueil reste la liste.
  const base = useLocation().pathname;
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const busy =
    navigation.state === "loading" && navigation.location?.pathname === base;
  function apply(form: HTMLFormElement | null, delay = 0) {
    if (!form) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(
      () => submit(form, { replace: true, preventScrollReset: true }),
      delay,
    );
  }
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const sort = readSort(params.get("tri"), undefined, QUOTE_SORT_KEYS);
  function href(p: number) {
    const next = new URLSearchParams(location.search);
    next.set("page", String(p));
    return `?${next}`;
  }
  // Constat 6 : cinq vues avec compteur, les rares derrière « Plus de vues ».
  const view = (key: string, label: string): ViewTab => ({ key, label: t(label), count: counts[key] });
  const tabs = [
    view("all", "Tous"),
    view("open", "À traiter"),
    view("sent", "Envoyés"),
    view("accepted", "Acceptés"),
    view("archived", "Archives"),
  ];
  const more = [
    view("draft", "Brouillons"),
    view("ready", "Prêts à envoyer"),
    ...(showOwner ? [view("unopened", "Lien jamais ouvert"), view("viewed", "Lien ouvert, pas accepté")] : []),
    { ...view("relance", "À relancer"), label: t("À relancer ({n} j)", { n: FOLLOW_UP_DAYS }) },
    ...(showOwner ? [view("late", "Contresignature en retard")] : []),
    view("ordered", "Commandés"),
    view("deleted", "Corbeille"),
  ];
  const min = params.get("min"),
    max = params.get("max"),
    du = params.get("du"),
    au = params.get("au");
  const dayText = (d: string) =>
    formatDate(d, "fiche");
  const chips: Chip[] = [
    ...(showOwner && architects.length > 0
      ? [
          {
            label: t("Architecte"),
            value: archi ? (architects.find((a) => a.id === archi)?.name ?? null) : null,
            params: ["archi"],
            searchLabel: t("Rechercher un architecte"),
            options: architects.map((a) => ({ value: String(a.id), label: a.name })),
          },
        ]
      : []),
    {
      label: t("Montant"),
      value:
        min || max
          ? [min && `≥ ${min} €`, max && `≤ ${max} €`].filter(Boolean).join(" ")
          : null,
      params: ["min", "max"],
      fields: (
        <div className="grid grid-cols-2 gap-2">
          <div className="grid gap-1.5">
            <Label htmlFor="filtre-min">{t("De (€ HTVA)")}</Label>
            <Input id="filtre-min" name="min" inputMode="decimal" defaultValue={min ?? ""} autoFocus />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="filtre-max">{t("À (€ HTVA)")}</Label>
            <Input id="filtre-max" name="max" inputMode="decimal" defaultValue={max ?? ""} />
          </div>
        </div>
      ),
    },
    {
      label: t("Date"),
      value: du || au ? [du && `${t("du")} ${dayText(du)}`, au && `${t("au")} ${dayText(au)}`].filter(Boolean).join(" ") : null,
      params: ["du", "au"],
      fields: (
        <div className="grid gap-2">
          <div className="grid gap-1.5">
            <Label htmlFor="filtre-du">{t("Modifié du")}</Label>
            <DateInput id="filtre-du" name="du" defaultValue={du ?? ""} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="filtre-au">{t("au")}</Label>
            <DateInput id="filtre-au" name="au" defaultValue={au ?? ""} />
          </div>
        </div>
      ),
    },
  ];
  // Le champ suit l'adresse (« Effacer la recherche », retour arrière) sauf
  // pendant la saisie.
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const el = searchRef.current;
    if (el && document.activeElement !== el && el.value !== search) el.value = search;
  }, [search]);
  // `short` : carte mobile, libellé court pour laisser sa place au titre.
  const badgeOf = (q: (typeof quotes)[number], short = false) =>
    q.late ? (
      <StatusBadge status="late" title={t("Contresignature attendue depuis le {v1}", { v1: formatDate(q.late, "fiche") })}>
        {short ? t("En retard") : t("Contresignature en retard")}
      </StatusBadge>
    ) : (
      <StatusBadge status={statusOf(commercialStatus(q))}>{parts(commercialStatus(q))}</StatusBadge>
    );
  const amountOf = (q: (typeof quotes)[number]) =>
    q.total === null ? (
      <small className="danger-text">{t("Données illisibles, à réparer")}</small>
    ) : (
      money(q.total)
    );
  const hitsOf = (q: (typeof quotes)[number]) =>
    q.hits && (
      <ul className="line-hits">
        {q.hits.hits.map((h) => (
          <li key={`${h.piece}-${h.name}-${h.sku}`}>
            {h.name}
            {h.sku && ` (${h.sku})`} · {h.piece} · {h.versions.join(", ")}
          </li>
        ))}
        {q.hits.more > 0 && <li>{(q.hits.more > 1 ? tx("et {more} autres lignes", { more: q.hits.more }) : tx("et {more} autre ligne", { more: q.hits.more }))}</li>}
      </ul>
    );
  const dateOf = (q: (typeof quotes)[number]) => <DateListe value={q.updatedAt} />;
  return (
    <main id="contenu" className="workspace">
      <header className="list-header">
        <div>
          <h1>{showOwner ? t("Devis") : t("Mes devis")}</h1>
        </div>
      </header>
      {result?.error && (
        <p role="alert" className="error">
          {result.error}
        </p>
      )}
      {gone && (
        <div role="status" className="success list-undo" {...trashPause}>
          {restorer.state !== "idle" ? (
            <>{t("Restauration…")}</>
          ) : restorer.data?.error ? (
            <span>{restorer.data.error}</span>
          ) : restored ? (
            <>{tx("Devis « {v1} » restauré.", { v1: gone.title || t("Sans titre") })}</>
          ) : (
            <>
              {tx("Devis « {v1} » mis à la corbeille.", { v1: gone.title || t("Sans titre") })}
              <Button variant="link"
                type="button"
                onClick={() =>
                  restorer.submit(
                    { intent: "restore-trash", version: String(gone.version) },
                    { method: "post", action: `/app/quotes/${gone.id}` },
                  )
                }
              >
                {t("Annuler")}
              </Button>
            </>
          )}
        </div>
      )}
      <ViewTabs
        tabs={tabs}
        more={more}
        current={filter}
        param="status"
        fallback="all"
        label={t("Vues des devis")}
      >
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex w-full min-w-0 items-center gap-2 min-[701px]:w-auto">
          <Form method="get" role="search" className="relative min-w-0 flex-1 min-[701px]:w-80 min-[701px]:flex-none">
            {[...params.entries()]
              .filter(([k]) => k !== "q" && k !== "page")
              .map(([k, v]) => (
                <input key={k} type="hidden" name={k} value={v} />
              ))}
            <SearchField
              ref={searchRef}
              wrapperClassName="max-w-none"
              onChange={(e) => apply(e.currentTarget.form, 250)}
              name="q"
              aria-label={t("Rechercher un devis")}
              placeholder={t("Rechercher un devis, un client…")}
              title={t("Projet, client, n°, référence, marque")}
              defaultValue={search}
            />
            <noscript>
              <Button variant="outline">{t("Rechercher")}</Button>
            </noscript>
          </Form>
          <SortSheet sort={sort} columns={QUOTE_SORTS} />
          </div>
          <FilterChips chips={chips} />
        </div>
        {quotes.length ? (
          <>
            {/* Grand écran : tableau, une ligne par devis (environ 56 px). */}
            <Table className="table-fixed max-[700px]:hidden" aria-busy={busy}>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  {/* Lignes basses (relecture 7, défaut 3) : sous 1180 px, la date
                      passe sous le numéro et l'architecte se lit par le filtre ;
                      au-dessus, il tient sous le client, sans préfixe. */}
                  <SortHeader column="projet" sort={sort} className="pl-0">{t("Projet")}</SortHeader>
                  <SortHeader column="client" sort={sort} label="Client" className="w-[22%] max-[1023px]:hidden min-[1180px]:w-[30%]">
                    {t("Client")}
                    {showOwner && <span className="max-[1179px]:hidden">{t(" · Architecte")}</span>}
                  </SortHeader>
                  <SortHeader column="statut" sort={sort} kind="step" className="w-44">{t("Statut")}</SortHeader>
                  <SortHeader column="montant" sort={sort} className="w-32">
                    {t("Prix public HTVA")}
                  </SortHeader>
                  <SortHeader column="date" sort={sort} className="w-24 pr-0 max-[1179px]:hidden">
                    {t("Modifié")}
                  </SortHeader>
                </TableRow>
              </TableHeader>
              <TableBody>
                {quotes.map((q) => (
                  // Toute la ligne ouvre le devis, comme Architectes et À facturer
                  // (relecture 4, défaut 6) : le lien du titre s'étire sur la ligne.
                  <TableRow key={q.id} className="relative cursor-pointer has-[a:focus-visible]:bg-muted/50">
                    <TableCell className="py-2 pl-0 whitespace-normal">
                      {/* Titre entier, à la ligne au besoin (Cyril, 10/12/2026 : un nom se lit en entier). */}
                      <Link
                        to={`/app/quotes/${q.id}`}
                        className="block font-medium break-words whitespace-normal text-foreground no-underline after:absolute after:inset-0 after:content-[''] hover:underline focus-visible:outline-none focus-visible:after:rounded-md focus-visible:after:ring-2 focus-visible:after:ring-ring"
                      >
                        {tidy(q.title)}
                      </Link>
                      {/* Tablette : client et date sous le titre, qui garde la place
                          de lire le nom entier sans colonne de 40 px. */}
                      <span className="block text-xs text-muted-foreground">
                        {q.number}
                        <span className="tabular-nums min-[1180px]:hidden"> · {dateOf(q)}</span>
                      </span>
                      <span className="block text-sm break-words text-muted-foreground min-[1024px]:hidden">
                        {q.customer || t("Client à choisir")}
                      </span>
                      {showOwner && q.owner && (
                        <span className="block text-xs break-words text-muted-foreground min-[1024px]:hidden">
                          {t("Architecte : {nom}", { nom: q.owner })}
                        </span>
                      )}
                      {hitsOf(q)}
                    </TableCell>
                    <TableCell className="py-2 whitespace-normal max-[1023px]:hidden">
                      {/* Nom entier, à la ligne au besoin. */}
                      <span className="block break-words">
                        {q.customer || t("Client à choisir")}
                      </span>
                      {/* « Client » = le client final ; l'architecte est nommé comme tel
                          (relecture 4, défaut 7). */}
                      {showOwner && q.owner && (
                        <span className="block text-xs break-words text-muted-foreground max-[1179px]:hidden">
                          {q.owner}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="py-2">
                      {badgeOf(q)}
                      {/* Mikado Deco : ce que le client a fait du lien (Cyril, 05/12/2026). */}
                      {showOwner && q.link && (
                        <span className="block truncate text-xs">
                          <LinkLine link={q.link} />
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="py-2 text-right tabular-nums">{amountOf(q)}</TableCell>
                    <TableCell className="py-2 pr-0 text-muted-foreground tabular-nums max-[1179px]:hidden">{dateOf(q)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {/* Petit écran : une carte de trois lignes, entièrement cliquable. */}
            <ul className="m-0 grid grid-cols-1 list-none divide-y divide-border border-y border-border p-0 min-[701px]:hidden" aria-busy={busy}>
              {quotes.map((q) => (
                <li key={q.id} className="relative grid min-h-11 min-w-0 grid-cols-1 gap-0.5 px-1 py-2.5 hover:bg-muted/50">
                  <div className="flex min-w-0 items-start gap-2">
                    <Link
                      to={`/app/quotes/${q.id}`}
                      className="min-w-0 flex-1 font-medium break-words text-foreground no-underline after:absolute after:inset-0 after:rounded-md focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring"
                    >
                      {tidy(q.title)}
                    </Link>
                    <span className="flex-none">{badgeOf(q, true)}</span>
                  </div>
                  <span className="text-sm break-words text-muted-foreground">{q.customer || t("Client à choisir")}</span>
                  {showOwner && q.owner && (
                    <span className="text-xs break-words text-muted-foreground">{t("Architecte : {nom}", { nom: q.owner })}</span>
                  )}
                  {/* Montant toujours à droite de la première ligne ; le numéro et
                      la date passent à la ligne entre eux s'il le faut
                      (relecture 5, défaut 26). */}
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-2 text-sm">
                    {/* Sous 360 px, la date passe sur sa ligne, sans « · » laissé
                        en fin de ligne (relecture 6, défaut 13). */}
                    <span className="min-w-0 text-muted-foreground">
                      <span className="whitespace-nowrap">{q.number}</span>
                      <span className="max-[359px]:hidden"> · </span>
                      <span className="whitespace-nowrap tabular-nums max-[359px]:block">{dateOf(q)}</span>
                    </span>
                    <span className="font-medium whitespace-nowrap tabular-nums">{amountOf(q)}</span>
                  </div>
                  {hitsOf(q)}
                </li>
              ))}
            </ul>
          </>
        ) : (
          <EmptyList search={search} filter={filter} canQuote={canQuote} views={[...tabs, ...more]} elsewhere={elsewhere} />
        )}
        {total > 0 && (
          <footer className="pagination">
            <span>
              {tx("{total} devis{v1}", { total, v1: pages > 1 && t(" · page {page} sur {pages}", { page, pages }) })}
            </span>
            {pages > 1 && (
              <div>
                {/* Les deux boutons restent en place ; celui qui ne mène
                    nulle part est grisé, pour ne pas déplacer l’autre. */}
                {page > 1 ? (
                  <Link className="button" to={href(page - 1)}>
                    {t("Précédent")}
                  </Link>
                ) : (
                  <span className="button" aria-disabled="true">
                    {t("Précédent")}
                  </span>
                )}
                {page < pages ? (
                  <Link className="button" to={href(page + 1)}>
                    {t("Suivant")}
                  </Link>
                ) : (
                  <span className="button" aria-disabled="true">
                    {t("Suivant")}
                  </span>
                )}
              </div>
            )}
          </footer>
        )}
      </ViewTabs>
    </main>
  );
}

const EMPTY: Record<string, [string, string]> = {
  open: ["Aucun devis ouvert", "Les devis pas encore envoyés au client apparaîtront ici."],
  late: ["Aucune contresignature en retard", "Un accord du client resté sans contresignature après l'échéance apparaîtra ici."],
  relance: [
    "Aucun devis à relancer",
    `Un devis envoyé depuis ${FOLLOW_UP_DAYS} jours sans réponse apparaîtra ici.`,
  ],
  accepted: ["Aucun devis accepté", "Les propositions acceptées en ligne par le client apparaîtront ici."],
  draft: ["Aucun brouillon", "Les devis en cours de rédaction apparaîtront ici."],
  ready: ["Aucun devis prêt à envoyer", "Un devis complet, pas encore envoyé, apparaîtra ici."],
  sent: ["Aucun devis envoyé", "Les devis envoyés au client apparaîtront ici."],
  unopened: ["Aucun lien en attente", "Un lien client que le client n'a pas encore ouvert apparaîtra ici."],
  viewed: ["Aucun lien ouvert en attente", "Un lien ouvert par le client, pas encore accepté, apparaîtra ici."],
  ordered: ["Aucune commande", "Les devis transformés en commande apparaîtront ici."],
  archived: ["Aucun devis archivé", "Les devis que vous archivez sont rangés ici."],
  deleted: ["La corbeille est vide", "Les devis supprimés restent ici, prêts à être restaurés."],
};

/** État vide : un premier devis à créer, ou une recherche sans résultat
 * qu'on efface d'un clic. */
function EmptyList({
  search,
  filter,
  canQuote,
  views,
  elsewhere,
}: {
  search: string;
  filter: string;
  canQuote: boolean;
  /** Vues de la page, dans l'ordre des onglets puis de « Plus de vues ». */
  views: ViewTab[];
  /** Résultats de la recherche par vue (sans résultat dans la vue courante). */
  elsewhere: Record<string, number> | null;
}) {
  const { t, tx } = useT();
  const { pathname: base, search: query } = useLocation();
  if (search) {
    // Relecture 3, défaut 31 (Eventbrite) : les filtres restent au-dessus ;
    // « Effacer la recherche » garde la vue, les filtres et le tri,
    // « Effacer les filtres » ne garde que la vue et le tri.
    const next = new URLSearchParams(query);
    next.delete("q");
    next.delete("page");
    const rest = next.toString();
    const bare = new URLSearchParams();
    for (const k of ["status", "tri"]) {
      const v = next.get(k);
      if (v) bare.set(k, v);
    }
    const filtered = [...next.keys()].some((k) => k !== "status" && k !== "tri");
    // « 0 dans À traiter · 1 dans Tous » et un lien vers la vue qui répond
    // (relecture 5, défaut 5) : « Tous » d'abord, puis l'ordre des onglets.
    const here = views.find((v) => v.key === filter);
    const other = views.filter((v) => v.key !== filter && (elsewhere?.[v.key] ?? 0) > 0);
    const best = other[0];
    const toView = (key: string) => {
      const p = new URLSearchParams(query);
      p.delete("page");
      if (key === "all") p.delete("status");
      else p.set("status", key);
      const s = p.toString();
      return s ? `${base}?${s}` : base;
    };
    const summary = best
      ? [
          ...(here ? [t("0 dans {vue}", { vue: here.label })] : []),
          ...other.slice(0, 3).map((v) => t("{n} dans {vue}", { n: elsewhere?.[v.key] ?? 0, vue: v.label })),
        ].join(" · ")
      : null;
    return (
      <EmptyState
        role="status"
        icon={<SearchX />}
        title={tx("Aucun devis pour « {search} »", { search })}
        description={summary ?? t("Projet, client, n°, référence ou marque")}
        action={
          <>
            {best && (
              <Button asChild>
                <Link to={toView(best.key)} replace preventScrollReset>
                  {tx("Voir dans {vue}", { vue: best.label })}
                </Link>
              </Button>
            )}
            {filtered && (
              <Button variant="outline" asChild>
                <Link to={bare.toString() ? `${base}?${bare}` : base} replace preventScrollReset>
                  {t("Effacer les filtres")}
                </Link>
              </Button>
            )}
            <Button variant="outline" asChild>
              <Link to={rest ? `${base}?${rest}` : base} replace preventScrollReset>
                {t("Effacer la recherche")}
              </Link>
            </Button>
          </>
        }
      />
    );
  }
  if (filter !== "all") {
    const [title, text] = EMPTY[filter] || ["Aucun devis", ""];
    return (
      <EmptyState
        icon={<FileText />}
        title={title}
        description={text || undefined}
        action={
          <Button variant="outline" asChild>
            <Link to={base}>{t("Voir tous les devis")}</Link>
          </Button>
        }
      />
    );
  }
  if (!canQuote)
    return (
      <EmptyState
        icon={<FileText />}
        title={t("Aucun devis pour l'instant")}
        description={t("Les devis des architectes s’afficheront ici.")}
      />
    );
  return (
    <EmptyState
      icon={<FileText />}
      title={t("Votre premier projet commence ici")}
      description={t("Votre premier devis s’affichera ici.")}
      action={
        <Form method="post">
          <Button>{t("Créer un devis")}</Button>
        </Form>
      }
    />
  );
}
