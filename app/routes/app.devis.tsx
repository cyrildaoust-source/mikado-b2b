import { useCatalogueLinks } from "../components/catalog/QuoteDestination";
import { brandHref, customerQuotesHref } from "../domain/relations";
import { getCatalogProduct } from "../services/catalog.server";
import { ProjectPreview } from "../components/ProjectPreview";
import { projectImages } from "../domain/project-images";
import { Disclosure } from "../components/Disclosure";
import { tidy } from "../domain/typography";
import { useEffect, useRef } from "react";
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
import { shopInfo } from "../services/shopify-api.server";
import { FOLLOW_UP_DAYS, stage } from "../domain/dashboard";
import { pageTitle } from "../domain/brand";
import { linkState } from "../domain/journal";
import { LinkLine } from "../components/activity/Journal";
import { LINE_SEARCH_MIN, lineHits, mergeHits } from "../domain/line-search";
import { INTL, langOfMatches, translate } from "../i18n/core";
import { useT } from "../i18n/react";
import { useListPreview } from "../components/VoirPlus";
import { PageLinks } from "../components/ui/PageLinks";
import { commercialStatus } from "../domain/quote-status";
import { quoteListFilters } from "../domain/quote-list";
import { StatusBadge } from "../components/StatusBadge";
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
  const page = Number(u.searchParams.get("page"));
  const scope = ownerScope(c) ?? archi;
  // Après « Archiver », retour sur la liste avec « Annuler » (constat 23,
  // 15/12/2026 ; la corbeille a disparu).
  const archivedId = Number(u.searchParams.get("archive")) || 0;
  const productId = u.searchParams.get("produit");
  const product = productId ? await getCatalogProduct(c.admin, productId, { specs: false, cached: true }) : null;

  if (productId && !product) throw new Response("Produit introuvable", { status: 404 });
  const vendor = u.searchParams.get("marque")?.trim().slice(0, 250);
  const customer = u.searchParams.get("client")?.trim().slice(0, 250);

  const relation = product
    ? { field: "produit", value: product.numericId, label: product.title, href: `/app/catalogue/${product.numericId}` }
    : customer ? { field: "client", value: customer, label: customer, href: "" }
    : vendor ? { field: "marque", value: vendor, label: vendor, href: brandHref(vendor) } : null;

  const result = await listQuotes(c.shop, search, filter, page, scope, sort, product ? { product } : { vendor, customer });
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
    relation,
    quotes: result.quotes.map((q) => {
      const final = q.decisions[0]?.net;
      const state = readState(q.state);
      const unreadable = final == null && !state;
      return {
        ...q,
        owner: admin ? q.owner?.name ?? null : undefined,
        lineSearch: undefined,
        statusFilter: stage(q),
        images: projectImages(state?.groups ?? []),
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
  const keepQuote = useCatalogueLinks();
  const { t, tx, parts, lang, money } = useT();

  const { quotes, total, pagination, sort, counts, search, filter, relation, archived, archi, architects, demo, showOwner, canQuote } =
      useLoaderData<typeof loader>(),
    result = useActionData<typeof action>();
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
  const location = useLocation();
  const base = location.pathname;
  const preview = useListPreview(quotes, 5, total, Boolean(search || archi || relation || filter !== "all" || pagination.current > 1 || new URLSearchParams(location.search).has("page")));
  // Petit téléphone : texte d'aide raccourci plutôt que coupé.
  const champ = useRef<HTMLInputElement>(null);
  useAideCourte(champ, [t("Projet, client, n°, référence, marque"), t("Projet, client…"), t("Rechercher…")]);
  const busy =
    navigation.state === "loading" && navigation.location?.pathname === base;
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
      {relation && (
        <div className="related-paths">
          {relation.href ? <Link to={keepQuote(relation.href)}>{relation.label}</Link> : <strong>{relation.label}</strong>}
          <Link to={base} aria-label={t("Voir tous les devis")}>{t("Tous les devis")} ×</Link>
        </div>
      )}
      <div className="list-card">
        <Form
          method="get"
          className="list-toolbar"
          onSubmit={(e) => {
            // Entrée : même envoi que la frappe, sans remonter en haut.
            e.preventDefault();
            apply(e.currentTarget);
          }}
        >
          {relation && <input type="hidden" name={relation.field} value={relation.value} />}
          <Input
            type="search"
            onChange={(e) => apply(e.currentTarget.form, 250)}
            name="q"
            aria-label={t("Rechercher un devis")}
            placeholder={t("Projet, client, n°, référence, marque")}
            ref={champ}
            defaultValue={search}
          />
          <NativeSelect
            name="status"
            aria-label={t("Statut du devis")}
            defaultValue={filter}
            onChange={(e) => apply(e.currentTarget.form)}
          >
            <option value="all">{t("Tous les devis actifs")} · {counts.all}</option>
            <option value="ongoing">{t("Devis en cours")}</option>
            <option value="open">{t("Ouverts · non envoyés")} · {counts.open}</option>
            <option value="draft">{t("Brouillons et modifications")}</option>
            <option value="ready">{t("Prêts à envoyer · non envoyés")}</option>
            <option value="sent">{t("Envoyés")} · {counts.sent}</option>
            {showOwner && <option value="unopened">{t("Lien jamais ouvert par le client")}</option>}
            {showOwner && <option value="viewed">{t("Lien ouvert · pas encore accepté")}</option>}
            <option value="relance">{tx("À relancer · {FOLLOW_UP_DAYS} jours sans réponse", { FOLLOW_UP_DAYS: FOLLOW_UP_DAYS })}</option>
            <option value="accepted">{t("Acceptés ou commandés")} · {counts.accepted}</option>
            <option value="ordered">{t("Commandes créées")}</option>
            <option value="archived">{t("Archivés")} · {counts.archived}</option>
          </NativeSelect>
          <NativeSelect
            name="tri"
            aria-label={t("Trier les devis")}
            defaultValue={sort}
            onChange={(e) => apply(e.currentTarget.form)}
          >
            <option value="date-desc">{t("Plus récents d’abord")}</option>
            <option value="date-asc">{t("Plus anciens d’abord")}</option>
            <option value="montant-desc">{t("Total HTVA décroissant")}</option>
            <option value="montant-asc">{t("Total HTVA croissant")}</option>
          </NativeSelect>
          {showOwner && architects.length > 0 && (
            <NativeSelect
              name="archi"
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
          )}
          <noscript>
            <Button variant="secondary">{t("Rechercher")}</Button>
          </noscript>
        </Form>
        {quotes.length ? (
          <ul className="project-list" id="devis" tabIndex={-1} aria-busy={busy}>
            {preview.items.map((q) => (
              <li key={q.id}>
                <Link className="project-open" to={`/app/quotes/${q.id}`}>
                  <ProjectPreview images={q.images} />
                  <strong>{tidy(q.title)}</strong>
                </Link>
                <span>
                  {q.statusFilter && q.statusFilter !== "check" ? (
                    <Link className="quote-status-link" to={`${base}?status=${q.statusFilter}`}>
                      <StatusBadge tone={/^(Prêt|Accepté|Commandé|Contresigné|Facturé)/.test(commercialStatus(q)) ? "success" : "info"}>
                        {parts(commercialStatus(q))}
                      </StatusBadge>
                    </Link>
                  ) : <Link to={`/app/quotes/${q.id}`}>{parts(commercialStatus(q))}</Link>}
                  {showOwner && <LinkLine link={q.link} />}
                </span>
                <span className="project-price">
                  {q.total === null ? (
                    <small className="danger-text">{t("Données illisibles, à réparer")}</small>
                  ) : (
                    tx("{v1} HTVA", { v1: money(q.total) })
                  )}
                  {q.final && <small>{t("Vente finale acceptée")}</small>}
                </span>
                <Disclosure
                  title={<>{t("Détails")}<span className="visually-hidden"> {tidy(q.title)}</span></>}
                  key={String(total === 1 && Boolean(search || archi))}
                  defaultOpen={total === 1 && Boolean(search || archi)}
                >
                  <dl>
                    <div><dt>{t("Devis")}</dt><dd><Link to={`/app/quotes/${q.id}`}>{q.number}</Link></dd></div>
                    <div><dt>{t("Client")}</dt><dd>{q.customer ? <Link to={customerQuotesHref(q.customer)}>{q.customer}</Link> : t("Client à choisir")}</dd></div>
                    {showOwner && q.owner && <div><dt>{t("Architecte")}</dt><dd><Link to={`/app/activite/${q.ownerId}`}>{q.owner}</Link></dd></div>}
                    <div><dt>{t("Dernière activité")}</dt><dd>{new Date(q.updatedAt).toLocaleDateString(INTL[lang])}</dd></div>
                  </dl>
                </Disclosure>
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
              </li>
            ))}
          </ul>
        ) : (
          <EmptyList search={search} filter={filter} canQuote={canQuote} />
        )}
        {total > 0 && (
          preview.short || pagination.count === 1
            ? preview.toggle
            : <PageLinks page={pagination} target="devis" label={showOwner ? t("Devis") : t("Mes devis")} />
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
    return (
      <div className="empty-state">
        <p>{t(EMPTY.get(filter) || "Aucun devis.")}</p>
        <Link className="button" to={base}>
          {t("Voir tous les devis")}
        </Link>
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
