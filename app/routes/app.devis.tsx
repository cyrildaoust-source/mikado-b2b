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
import { readSort, sortValue, SortHeader, SortSheet } from "../components/lists/Sort";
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
import { langOfMatches, translate, screenIntl } from "../i18n/core";
import { useT } from "../i18n/react";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { NativeSelect } from "~/components/ui/native-select";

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
  const sort = readSort(u.searchParams.get("tri"));
  const opts: QuoteListOptions = {
    sort: sortValue(sort) as QuoteListOptions["sort"],
    min: euros("min"),
    max: euros("max"),
    from: day("du"),
    to: day("au"),
  };
  const [result, counts] = await Promise.all([
    listQuotes(c.shop, search, filter, page, scope, opts),
    countQuoteViews(c.shop, search, scope, opts),
  ]);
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
        final: finals.has(q.id),
        unreadable,
        hits: hitsOf(q),
      };
    }),
    search,
    filter,
    counts,
    trashed,
    archi: admin ? picked : null,
    architects,
    demo: c.demo,
    // Compte Mikado Deco : l'architecte sous le client, pas de création.
    showOwner: c.user?.role === "admin",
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
  const { t, tx, parts } = useT();
  const { quotes, total, page, pages, search, filter, counts, trashed, archi, architects, showOwner, canQuote } =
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
  const sort = readSort(params.get("tri"));
  function href(p: number) {
    const next = new URLSearchParams(location.search);
    next.set("page", String(p));
    return `?${next}`;
  }
  // Constat 6 : quatre vues avec compteur, les rares derrière « … ».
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
    view("ordered", "Commandés"),
    view("deleted", "Corbeille"),
  ];
  const min = params.get("min"),
    max = params.get("max"),
    du = params.get("du"),
    au = params.get("au");
  const dayText = (d: string) =>
    new Date(`${d}T12:00:00Z`).toLocaleDateString(screenIntl(), { day: "numeric", month: "short" });
  const chips: Chip[] = [
    ...(showOwner && architects.length > 0
      ? [
          {
            label: t("Architecte"),
            value: archi ? (architects.find((a) => a.id === archi)?.name ?? null) : null,
            params: ["archi"],
            fields: (
              <NativeSelect name="archi" aria-label={t("Architecte")} required defaultValue="">
                <option value="" disabled>
                  {t("Choisir…")}
                </option>
                {architects.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </NativeSelect>
            ),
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
        <>
          <label>
            {t("De (€ HTVA)")}
            <Input name="min" inputMode="decimal" placeholder="0" />
          </label>
          <label>
            {t("À (€ HTVA)")}
            <Input name="max" inputMode="decimal" />
          </label>
        </>
      ),
    },
    {
      label: t("Date"),
      value: du || au ? [du && `${t("du")} ${dayText(du)}`, au && `${t("au")} ${dayText(au)}`].filter(Boolean).join(" ") : null,
      params: ["du", "au"],
      fields: (
        <>
          <label>
            {t("Modifié du")}
            <Input type="date" name="du" />
          </label>
          <label>
            {t("au")}
            <Input type="date" name="au" />
          </label>
        </>
      ),
    },
  ];
  return (
    <main className="workspace">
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
      <div className="list-card">
        <ViewTabs
          tabs={tabs}
          more={more}
          current={filter}
          param="status"
          fallback="all"
          label={t("Vues des devis")}
        />
        <Form method="get" className="list-toolbar lt-toolbar">
          {[...params.entries()]
            .filter(([k]) => k !== "q" && k !== "page")
            .map(([k, v]) => (
              <input key={k} type="hidden" name={k} value={v} />
            ))}
          <Input
            type="search"
            onChange={(e) => apply(e.currentTarget.form, 250)}
            name="q"
            aria-label={t("Rechercher un devis")}
            placeholder={t("Rechercher")}
            title={t("Projet, client, n°, référence, marque")}
            defaultValue={search}
          />
          <noscript>
            <Button variant="outline">{t("Rechercher")}</Button>
          </noscript>
        </Form>
        <div className="lt-filters">
          <FilterChips chips={chips} />
          <SortSheet sort={sort} />
        </div>
        {quotes.length ? (
          <table className="lt-table" aria-busy={busy}>
            <thead>
              <tr>
                <th scope="col">{t("Projet")}</th>
                <th scope="col">{t("Client")}</th>
                <th scope="col">{t("Statut")}</th>
                <SortHeader column="montant" sort={sort} className="lt-num">
                  {t("Total HTVA")}
                </SortHeader>
                <SortHeader column="date" sort={sort}>
                  {t("Modifié")}
                </SortHeader>
              </tr>
            </thead>
            <tbody>
              {quotes.map((q) => (
                <tr key={q.id}>
                  <td className="lt-main">
                    <Link to={`/app/quotes/${q.id}`} className="lt-title" title={tidy(q.title)}>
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
                  </td>
                  <td data-label={t("Client")} className="lt-side">
                    <span className="lt-wrap">{q.customer || t("Client à choisir")}</span>
                    {showOwner && q.owner && <small className="lt-wrap">{q.owner}</small>}
                  </td>
                  <td data-label={t("Statut")}>
                    <s-badge
                      tone={
                        /^(Prêt|Accepté|Commandé|Contresigné|Facturé|Livré)/.test(commercialStatus(q))
                          ? "success"
                          : "info"
                      }
                    >
                      {parts(commercialStatus(q))}
                    </s-badge>
                    {/* Mikado Deco : ce que le client a fait du lien (Cyril, 05/12/2026). */}
                    {showOwner && <LinkLine link={q.link} />}
                  </td>
                  <td data-label={t("Total HTVA")} className="lt-num">
                    {q.total === null ? (
                      <small className="danger-text">{t("Données illisibles, à réparer")}</small>
                    ) : (
                      money(q.total)
                    )}
                  </td>
                  <td data-label={t("Modifié")}>{new Date(q.updatedAt).toLocaleDateString(screenIntl())}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <EmptyList search={search} filter={filter} canQuote={canQuote} />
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
      </div>
    </main>
  );
}

const EMPTY: Record<string, [string, string]> = {
  open: ["Aucun devis ouvert", "Les devis pas encore envoyés au client apparaîtront ici."],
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
}: {
  search: string;
  filter: string;
  canQuote: boolean;
}) {
  const { t, tx } = useT();
  const base = useLocation().pathname;
  if (search)
    return (
      <div className="empty-state">
        <h2>{tx("Aucun devis pour « {search} »", { search })}</h2>
        <p>{t("Essayez un client ou une référence.")}</p>
        <Link
          className="button"
          to={filter === "all" ? base : `${base}?status=${filter}`}
        >
          {t("Effacer la recherche")}
        </Link>
      </div>
    );
  if (filter !== "all") {
    const [title, text] = EMPTY[filter] || ["Aucun devis", ""];
    return (
      <div className="empty-state">
        <h2>{title}</h2>
        {text && <p>{text}</p>}
        <Link className="button" to={base}>
          {t("Voir tous les devis")}
        </Link>
      </div>
    );
  }
  if (!canQuote)
    return (
      <div className="empty-state">
        <h2>{t("Aucun devis pour l'instant")}</h2>
        <p>{t("Les devis des architectes s’afficheront ici.")}</p>
      </div>
    );
  return (
    <div className="empty-state">
      <h2>{t("Votre premier projet commence ici")}</h2>
      <p>
        {t("Votre premier devis s’affichera ici.")}
      </p>
      <Form method="post">
        <Button>{t("Créer un devis")}</Button>
      </Form>
    </div>
  );
}
