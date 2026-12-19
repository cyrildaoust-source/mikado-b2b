import { FilePlus2, Images, SlidersHorizontal, Truck } from "lucide-react";
import type { AddResult } from "../components/catalog/AddToQuote";
import { ChoiceLists, ProductChoices, Quantity, useProductChoices } from "../components/catalog/ProductChoices";
import { translateLead } from "../i18n/core";
import { Button } from "../components/ui/button";
import { brandHref, brandQuotesHref, tagLabel } from "../domain/relations";
import { linkedQuoteCount } from "../services/quotes.server";
import { tidy } from "../domain/typography";
import { useAutoDismiss } from "../components/useAutoDismiss";
import { useToast } from "../components/ui/Toast";
import { useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useDragPreview } from "../components/quote/useDragPreview";
import {
  Form,
  isRouteErrorResponse,
  Link,
  useFetcher,
  useLoaderData,
  useLocation,
  useNavigate,
  useNavigation,
  useNavigationType,
  useRouteLoaderData,
  type LoaderFunctionArgs,
  type ClientLoaderFunctionArgs,
  type ShouldRevalidateFunctionArgs,
} from "react-router";
import { catalogReadOnly, context, ownerScope } from "../services/context.server";
import { currentQuotePanel } from "../services/current-quote.server";
import { openQuotes } from "../services/catalog-quote.server";
import {
  catalogFacets,
  demoThumbnail,
  listCatalog,
  otherShelfCount,
} from "../services/catalog.server";
import { browseCatalog, globalHint, type BrowseCard } from "../services/catalog-index.server";
import { loadUsualLeadTimes, withUsualLead } from "../services/lead-times.server";
import { shelfOf, showSparePartsNav } from "../domain/spare-parts";
import { money } from "../domain/format";
import { sized, widths } from "../components/catalog/image";
import { CatalogueGrid, CatalogueTitle, CatalogueSkeleton } from "../components/catalog/CatalogueGrid";
import { Picker } from "../components/catalog/Picker";
import { ListActions } from "../components/VoirPlus";
import { MoreProducts } from "../components/catalog/MoreProducts";
import { useStableFilters } from "../components/useStableFilters";
import { useAideCourte } from "../components/useAideCourte";
import { groupOf, UNIVERSE_LABELS, UNIVERSES, universeOf, universeOfCategory } from "../domain/categories";
import { chooseFinish, FinishChooserHost } from "../components/catalog/FinishChooser";
import { CataloguePriceMenu, DockMenu } from "../components/catalog/CatalogueMenus";
import { CataloguePrice } from "../components/ProPrice";
import { pageTitle } from "../domain/brand";
import { readRoom, saveRoom } from "../lib/room-choice";
import { catalogueLinks, NO_QUOTE, QUOTE_PARAM, targetRoomId } from "../domain/add-target";
import { marquerChargee, nommerPhoto, useChangement } from "../lib/mouvement";
import { ChiffresRoulants } from "../components/ChiffresRoulants";
import { useT } from "../i18n/react";
import { catalogSearch, mergeCatalogPage, parseCatalogQuery } from "../domain/catalog-query";
import { jeton } from "../design/jetons";
import { Checkbox } from "~/components/ui/checkbox";
import { Input } from "~/components/ui/input";

export const meta = ({ location }: { location: { search: string } }) => {
  const p = new URLSearchParams(location.search);
  return [
    {
      title: pageTitle(
        shelfOf(p.get("rayon")) === "pieces"
          ? "Pièces détachées"
          : UNIVERSE_LABELS[universeOf(p.get("univers"))!] || "Catalogue",
      ),
    },
  ];
};

type FamilyCount = { type: string; count: number };
type DesignerCount = { name: string; count: number };
type ModelCount = { title: string; count: number };
type CatalogTotal = { models: number; products: number };
type QuoteChoice = { id: number; title: string; customer: string; number: string };
type BrowseExtras = {
  families: FamilyCount[] | null;
  designers: DesignerCount[];
  model: ModelCount | null;
  total: CatalogTotal | null;
  hint: string | null;
};
type Facets = Awaited<ReturnType<typeof catalogFacets>>;

function usesIndex(filters: ReturnType<typeof parseCatalogQuery>) {
  // Pour une recherche libre, Shopify peut classer directement les résultats
  // par pertinence et ne renvoyer que la page demandée.
  return !!(filters.vendors.length || filters.types.length || filters.designers.length || filters.sort);
}

function noBrowseExtras(): BrowseExtras {
  return { families: null, designers: [], model: null, total: null, hint: null };
}

/** Page suivante d'une liste : les filtres sont déjà affichés. */
function noFacets(): Facets {
  return { vendors: [], types: [], keywords: {} };
}

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  const readOnly = catalogReadOnly(c);
  const params = new URL(request.url).searchParams;
  const filters = parseCatalogQuery(params);
  // Seul le volet du devis omet ces données. Une navigation directe
  // conserve le catalogue complet, même avec l’adresse du volet.
  const panel = params.get("panneau") === "devis" && request.headers.get("Sec-Fetch-Dest") === "empty";
  try {
    const page = !!filters.after;
    const read = async (f: typeof filters) => {
      if (usesIndex(f)) return browseCatalog(c.admin, c.shop, { ...f, panel });
      const list = await listCatalog(c.admin, f);
      const items: BrowseCard[] = c.demo
        ? list.items.map((item) => ({ ...item, image: demoThumbnail(item.image) }))
        : list.items;
      return { ...list, items, restart: false, ...noBrowseExtras() };
    };

    const [first, facets, quotes, openQuote, elsewhere, usual, related] = await Promise.all([
      read(filters),
      page ? noFacets() : catalogFacets(c.admin),
      page || panel || readOnly ? [] : openQuotes(c.shop, ownerScope(c)).catch(() => []),
      page || panel || readOnly
        ? null
        : currentQuotePanel(request, c.shop, ownerScope(c)).catch(() => null),
      page || panel || filters.enStock || (filters.rayon !== "pieces" && !showSparePartsNav(c.user))
        ? 0 : otherShelfCount(c.admin, filters).catch(() => 0),
      loadUsualLeadTimes(),
      !page && filters.vendors.length === 1
        ? linkedQuoteCount(c.shop, ownerScope(c), { vendor: filters.vendors[0] }) : 0,
    ]);
    const hint =
      filters.q && !first.items.length && !page
        ? (first.hint ??
          (!filters.vendors.length
            ? await globalHint(c.admin, filters.q, [...facets.vendors, ...facets.types]).catch(() => null)
            : null))
        : null;
    const list = hint ? await read({ ...filters, q: hint }) : first;
    const corrected = hint && list.items.length ? hint : null;
    return {
      ...list,
      related,
      items: withUsualLead(list.items, usual),
      hint: corrected ? null : hint,
      corrected,
      facets,
      families: list.families ?? [],
      filters,
      openQuote,
      quotes,
      elsewhere,
      demo: c.demo,
      error: null,
    };
  } catch {
    return unavailable(filters, c.demo);
  }
}

function unavailable(filters: ReturnType<typeof parseCatalogQuery>, demo: boolean) {
  const families: FamilyCount[] = [];
  const corrected: string | null = null;
  const quotes: QuoteChoice[] = [];
  return {
    items: [],
    restart: false,
    next: null,
    facets: noFacets(),
    ...noBrowseExtras(),
    families,
    corrected,
    filters,
    openQuote: null,
    quotes,
    related: 0,
    elsewhere: 0,
    demo,
    error: "Catalogue indisponible pour le moment. Réessayez dans un instant.",
  };
}

// Une panne du volet, y compris à sa première ouverture, ne doit pas
// remplacer le devis en cours de saisie par la page d’erreur.
export async function clientLoader({ request, serverLoader }: ClientLoaderFunctionArgs) {
  const params = new URL(request.url).searchParams;
  const filters = parseCatalogQuery(params);
  if (!filters.after && params.get("panneau") !== "devis") return serverLoader<typeof loader>();
  try {
    const result = await serverLoader<typeof loader>();
    return result?.filters ? result : unavailable(filters, false);
  } catch (error) {
    if (request.signal.aborted || ((error instanceof Response || isRouteErrorResponse(error)) && error.status < 500)) throw error;
    return unavailable(filters, false);
  }
}

/**
 * La liste ne dépend que de son adresse. Un enregistrement du devis (toutes les
 * 700 ms pendant la saisie) ne la recharge pas : elle reprenait sinon ses trois
 * appels Shopify, pour chaque page déjà chargée du catalogue ouvert à côté du
 * devis. Après un ajout depuis le catalogue lui-même, seule la page affichée se
 * recharge, pour le devis ouvert ; les pages suivantes restent telles quelles.
 */
export function shouldRevalidate({
  currentUrl,
  nextUrl,
  formMethod,
  formAction,
  defaultShouldRevalidate,
}: ShouldRevalidateFunctionArgs) {
  if (!formMethod || formMethod.toUpperCase() === "GET")
    return defaultShouldRevalidate;
  // Un tarif seul ne change pas les produits. Si sa redirection reprend
  // des filtres en attente, il faut aussi charger la nouvelle grille.
  if (formAction?.startsWith("/app/prix-pro"))
    return currentUrl.search !== nextUrl.search && defaultShouldRevalidate;
  if (!formAction?.startsWith("/app/catalogue")) return false;
  const fetcher =
    currentUrl.searchParams.has("apres") || currentUrl.searchParams.has("index");
  return !fetcher && defaultShouldRevalidate;
}

type ExtraPage = Pick<Awaited<ReturnType<typeof loader>>, "items" | "next" | "error"> & { scope: string };
// ScrollRestoration a besoin de toute la hauteur de la grille dès le premier
// rendu du retour. Chaque entrée de l'historique peut avoir une profondeur
// différente. Garder les cinq dernières grilles dans cet onglet seulement.
const recentGrids = new Map<string, ExtraPage>();

// Une entrée d’historique conserve l’ouverture des filtres pour le retour de fiche.
// Seules les clés aléatoires du routeur sont mémorisées, dans l’onglet courant.
const expandedFilters = new Set<string>();

export default function Catalogue() {
  const { t: tt, tx, lang } = useT();
  const choices = useProductChoices();
  const {
    items,
    next,
    facets,
    families,
    designers,
    model,
    total,
    hint,
    corrected,
    filters,
    openQuote,
    quotes,
    elsewhere,
    related,
    demo,
    error,
  } = useLoaderData<typeof loader>();
  const pieces = filters.rayon === "pieces";
  const location = useLocation();
  const navigation = useNavigation();
  const quoteParam = new URLSearchParams(location.search).get(QUOTE_PARAM);
  const target = quoteParam === "" ? NO_QUOTE : quoteParam;
  const nextParams = navigation.location?.pathname === location.pathname
    ? new URLSearchParams(navigation.location.search)
    : null;
  const nextTarget = nextParams ? nextParams.get(QUOTE_PARAM) : target;
  const nextFilters = nextParams && parseCatalogQuery(nextParams);
  const changingShelf = nextFilters && (nextFilters.rayon !== filters.rayon || nextFilters.univers !== filters.univers);
  const { page, apply, beforeAppend, beginSelection, linkFilters } = useStableFilters(
    `${filters.rayon}/${filters.univers ?? ""}`,
  );
  const champ = useRef<HTMLInputElement>(null);
  const aideLongue = pieces ? tt("Pièce, produit concerné, référence…") : tt("Produit, designer, type, référence…");
  useAideCourte(
    champ,
    pieces
      ? [aideLongue, tt("Pièce, référence…"), tt("Rechercher…")]
      : [aideLongue, tt("Produit, designer…"), tt("Rechercher…")],
    filters.univers,
  );

  const stocked = filters.enStock;
  const univers = filters.univers;
  const home = pieces
    ? "/app/catalogue?rayon=pieces"
    : univers
      ? `/app/catalogue?univers=${univers}`
      : "/app/catalogue";
  const otherShelf = (() => {
    const p = new URLSearchParams();
    if (!pieces) p.set("rayon", "pieces");

    if (filters.tag) p.set("tag", filters.tag);

    if (filters.q) p.set("q", filters.q);
    filters.vendors.forEach((v) => p.append("marque", v));
    return `/app/catalogue?${p}`;
  })();
  // Devis cible dans l'adresse (audit architecte, constat 10) : deux onglets
  // ouverts sur deux devis ne se mélangent plus.
  const keepQuote = catalogueLinks(nextTarget ?? (openQuote ? String(openQuote.id) : null));
  const navigate = useNavigate();
  const afterQuote = useRef<{ href: string; target: string }>();
  // Après « Tout effacer » ou un changement de rayon, les champs
  // appartiennent encore à la vue précédente jusqu’à la réponse.
  const destinationFilters = () => linkFilters.current ?? (changingShelf ? nextParams : null);
  const filter = (form: HTMLFormElement, name: string, delay = 0) => {
    // Le rayon peut encore attendre que le nouveau devis soit enregistré
    // dans l’historique. Compléter alors le lien sans lancer une autre requête.
    const queued = afterQuote.current;
    const destination = destinationFilters();
    if (!linkFilters.current) afterQuote.current = undefined;
    if (!destination) return apply(form, delay);
    const params = new URLSearchParams(destination);
    params.delete(name);
    if (name === "marque") params.delete("modele");
    for (const value of new FormData(form).getAll(name))
      if (typeof value === "string" && value) params.append(name, value);
    params.delete("apres");
    if (linkFilters.current) linkFilters.current = params;
    if (linkFilters.current && queued) {
      queued.href = `/app/catalogue?${params}`;
      return;
    }
    void navigate({ search: params.toString() }, { replace: !changingShelf, preventScrollReset: !changingShelf });
  };
  const navigationType = useNavigationType();
  const [advanced, setAdvanced] = useState(() => expandedFilters.has(location.key));
  useEffect(() => {
    if (advanced) expandedFilters.add(location.key);
    else expandedFilters.delete(location.key);
    if (expandedFilters.size > 40) expandedFilters.delete([...expandedFilters][0]);
  }, [advanced, location.key]);
  // Les liens du même rayon changent les cases dès le clic. Au retour du
  // navigateur, la sélection est restaurée en même temps que la grille.
  const linked = nextFilters && !changingShelf && linkFilters.current ? nextFilters : null;
  const selection = linked ?? filters;
  const selectionKey = linked && navigation.location ? navigation.location.key : location.key;
  const defaults = {
    marque: selection.vendors,
    famille: selection.types,
    designer: selection.designers,
    modele: selection.model,
    stock: selection.enStock,
    tri: selection.sort,
  };
  const [picked, setPicked] = useState({ key: selectionKey, ...defaults });
  if (picked.key !== selectionKey) {
    const restore = navigationType !== "REPLACE" || linkFilters.current;
    setPicked({ ...(restore ? defaults : picked), key: selectionKey });
  }
  const pick = (name: keyof typeof defaults, update: Partial<typeof defaults>) => {
    const form = champ.current?.form;
    if (!form) return;
    flushSync(() => setPicked({ ...picked, ...update }));
    filter(form, name);
  };
  const withFilters = (id?: number | null) => {
    // En changeant de tarif, conserver l'adresse exacte si le catalogue
    // est à jour. Sinon reprendre la saisie, comme au changement de devis.
    const pending = beginSelection();
    const destination = destinationFilters();
    if (!destination && id === undefined && !pending && nextTarget === target) return location.pathname + location.search;
    const form = destination ? null : champ.current?.form;
    const p = new URLSearchParams(form ? "" : destination ?? nextParams ?? location.search);
    if (form) for (const [name, value] of new FormData(form))
      if (typeof value === "string" && value) p.append(name, value);
    p.delete("apres");
    if (id !== undefined) p.set(QUOTE_PARAM, id === null ? NO_QUOTE : String(id));
    else if (!destination && nextTarget) p.set(QUOTE_PARAM, nextTarget);
    if (linkFilters.current) linkFilters.current = p;
    return p.size ? `/app/catalogue?${p}` : "/app/catalogue";
  };
  const choice = useRef(0);
  const chooseQuote = (id: number | null, flushSync = true) => {
    afterQuote.current = undefined;
    choice.current++;
    void navigate(withFilters(id), { replace: !changingShelf, preventScrollReset: !changingShelf, flushSync });
  };
  // Les liens suivent le nouveau choix dès le clic. L’ajout doit attendre
  // que le devis et les emplacements correspondants soient disponibles.
  const changingQuote = nextTarget !== target;
  const addingBlocked = changingQuote || !!(navigation.location && !nextParams);
  // Laisser le changement de devis remplacer l’entrée du catalogue avant
  // d’ouvrir une fiche. Sinon Précédent réactive le devis quitté.
  useEffect(() => {
    if (navigation.state !== "idle" || !afterQuote.current) return;
    const link = afterQuote.current;
    afterQuote.current = undefined;
    if (link.target === target) void navigate(link.href);
  }, [navigation.state, target, navigate]);
  // Le devis suit sur la fiche ouverte depuis une carte.
  const linkedQuote = changingQuote ? nextTarget : openQuote?.id ?? (target ? NO_QUOTE : null);
  const devis = linkedQuote ? `${QUOTE_PARAM}=${linkedQuote}` : "";
  const dockTarget = changingQuote ? quotes.find((q) => String(q.id) === nextTarget)?.id : openQuote?.id;
  const selectedQuote = quotes.find((q) => q.id === openQuote?.id);
  const otherQuotes = quotes.filter((q) => q.id !== openQuote?.id);
  const adder = useFetcher<AddResult>();
  const undoer = useFetcher<{ ok?: string; error?: string }>();
  const [added, setAdded] = useState<{ title: string; product: string; where: string; quote: number | "new"; choice: number; room?: string } | null>(null);
  const [roomId, setRoomId] = useState("");
  // Depuis le projet entier, proposer de choisir la pièce au moment de l'ajout.
  useEffect(() => {
    setRoomId(openQuote ? targetRoomId(openQuote.sections, readRoom(openQuote.id)) : "");
  }, [openQuote?.id]);
  const room = openQuote?.sections.find((s) => s.id === roomId);
  const lastRoom = room?.title || "";
  const chooseRoom = (id: string) => {
    if (!openQuote || addingBlocked) return;
    choice.current++;
    setRoomId(id);
    saveRoom(openQuote.id, id);
  };
  type Card = { id: string; numericId: string; title: string; variants: number; variantTitle?: string; qty?: string };
  const quickAdd = async (
    p: Card,
    placement?: string,
    where = lastRoom ? tt("dans {room}", { room: lastRoom }) : "",
    qty = "1",
  ) => {
    if (!choices.canQuote || addingBlocked || (placement && !openQuote)) return;
    const initialChoice = choice.current;
    const distribute = !placement && (choices.enabled || !openQuote);

    // Une option sans produit deviendrait une prestation invisible sur le lien client.
    const parents = placement === "option" && openQuote
      ? openQuote.sections.flatMap((s) => s.groups.map((g) => ({ value: g.id, label: g.name, detail: s.title })))
      : [];

    if (placement === "option" && !parents.length) return;
    let parent = parents.length === 1 ? parents[0] : undefined;
    let ids: string[] = [];
    let names: string[] = [];
    let dest: number | "new" | undefined = openQuote?.id;
    const variant =
      distribute || p.variants > 1 || parents.length > 1
        ? await chooseFinish({
            numericId: p.numericId,
            title: p.title,
            variantId: p.variants > 1 && !p.variantTitle ? undefined : p.id,
            action: parents.length ? tt("Ajouter en option")
              : !distribute && where ? tt("Ajouter {where}", { where }) : tt("Ajouter au devis"),
            optionTarget: parents.length > 1 ? {
              products: parents,
              select: (id) => { parent = parents.find((g) => g.value === id); },
            } : undefined,
            destination: distribute ? {
              project: openQuote?.title ?? "", rooms: openQuote?.sections ?? [], initial: room?.id, qty: Number(qty),
              catalogue: {
                id: openQuote?.id,
                variants: p.variants,
                choices: (openQuote ? [selectedQuote ?? { ...openQuote, customer: null }, ...otherQuotes] : quotes).map((q) => ({
                  id: q.id, title: q.title, detail: [q.number, q.customer].filter(Boolean).join(" · "),
                })),
              },
              select: (picked, quantity, quoteId, titles) => {
                ids = picked;
                qty = String(quantity);
                dest = quoteId;
                names = titles ?? [];
              },
            } : undefined,
          })
        : p.id;
    if (!variant || !dest || initialChoice !== choice.current) return;

    if (placement === "option") {
      if (!parent) return;
      placement = `option:${parent.value}`;
      where = tt("en option de {name}", { name: parent.label });
    }
    if (distribute) where = names.join(", ") || tt("À répartir");
    setAdded({ title: p.title, product: p.numericId, where, quote: dest, choice: initialChoice,
      room: distribute ? (ids.length === 1 ? ids[0] : "") : undefined });
    const data = new FormData();
    data.set("variant", variant);
    data.set("qty", qty);
    data.set("quote", String(dest));
    if (distribute) {
      data.set("distribute", "1");
      ids.forEach((id) => data.append("roomId", id));
    } else data.set("placement", placement ?? (room ? `section:${room.id}` : "end"));
    adder.submit(
      data,
      { method: "post", action: `/app/catalogue/${p.numericId}` },
    );
  };
  const [dragCard, setDragCard] = useState<Card | null>(null);
  const showDragPreview = useDragPreview();
  const [dropKey, setDropKey] = useState("");
  const dragRef = useRef<Card | null>(null);
  const dropZone = (key: string, placement: string, where: string) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!dragRef.current) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = "copy";
      if (dropKey !== key) setDropKey(key);
    },
    onDragLeave: (e: React.DragEvent) => {
      // SAFETY: relatedTarget d'un dragleave est un Node du document ou null.
      if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropKey("");
    },
    onDrop: (e: React.DragEvent) => {
      const card = dragRef.current;
      if (!card) return;
      e.preventDefault();
      e.stopPropagation();
      void quickAdd(card, placement, where, card.qty);
      dragRef.current = null;
      setDragCard(null);
      setDropKey("");
    },
  });
  // Ajout réussi : le message commun de l'outil, avec « Annuler » (relecture
  // du 15/12/2026 : le catalogue avait son propre bandeau).
  const toast = useToast();
  // Le bandeau commun charge son propre module. En cas de coupure, il
  // faut pouvoir signaler l’échec du menu sans nouvelle requête.
  const [menuError, setMenuError] = useState(false);
  const dismissError = useAutoDismiss(menuError, () => setMenuError(false), 5000);

  useEffect(() => {
    const d = adder.data;
    if (adder.state !== "idle" || !d?.ok || !added) return;
    if (!d.quote || (added.quote !== "new" && d.quote !== added.quote)) return;
    if (added.choice === choice.current && added.room !== undefined) {
      saveRoom(d.quote, added.room);
      // Après la réponse serveur, React termine déjà un rendu. Seul un clic direct exige un changement synchrone.
      if (d.quote !== openQuote?.id) chooseQuote(d.quote, false);
      else setRoomId(added.room);
    }
    const quote = String(d.quote),
      product = added.product;
    toast(
      added.room !== undefined && d.quoteTitle
        ? tt("Ajouté à {quote}, {room}.", { quote: d.quoteTitle, room: added.where })
        : tt("{title} ajouté{v1}", { title: added.title, v1: added.where ? ` ${added.where}` : "" }),
      d.line
        ? () => {
            const form = new FormData();
            form.set("intent", "undo");
            form.set("quote", quote);
            form.set("line", String(d.line));
            d.lines?.slice(1).forEach((id) => form.append("otherLine", id));
            undoer.submit(form, { method: "post", action: `/app/catalogue/${product}` });
          }
        : undefined,
    );
  }, [adder.state, adder.data]);
  useEffect(() => {
    if (undoer.state !== "idle" || !undoer.data) return;
    if (undoer.data.ok) {
      setAdded(null);
      toast(tt("Ajout annulé."));
    } else if (undoer.data.error) toast(tt(undoer.data.error));
  }, [undoer.state, undoer.data]);
  const totalBump = useChangement(openQuote?.total);
  // La coche du « + » reste le temps du message.
  useAutoDismiss(
    added && adder.state === "idle" && adder.data?.ok ? adder.data : null,
    () => setAdded(null),
  );
  const addedHere = added && adder.data?.quote === openQuote?.id && adder.state === "idle" && adder.data?.ok ? added.product : "";

  const query = (apres?: string) => `?${catalogSearch({ ...filters, q: corrected ?? filters.q, after: apres })}`;
  const available = useFetcher<typeof import("./app.catalogue-designers").loader>();
  const lazyDesigners = !usesIndex(filters);
  const designerQuery = catalogSearch({
    rayon: filters.rayon, univers: filters.univers, enStock: filters.enStock, tag: filters.tag,
  }).toString();
  const designerData = available.data && catalogSearch(available.data.filters).toString() === designerQuery
    ? available.data : null;
  useEffect(() => {
    if (advanced && lazyDesigners && !designerData?.designers) {
      available.load(`/app/catalogue-designers?${designerQuery}`);
    }
  }, [advanced, lazyDesigners, designerQuery]);
  const designerOptions = lazyDesigners ? designerData?.designers ?? [] : designers;
  const waitingForDesigners = advanced && lazyDesigners && (!designerData || available.state !== "idle");
  /** Adresse du catalogue avec une autre recherche ou un modèle ouvert. */
  const link = (change: { q?: string; model?: string }) =>
    keepQuote(`/app/catalogue?${catalogSearch({
      ...filters,
      q: change.q ?? corrected ?? filters.q,
      model: change.model,
      after: undefined,
    })}`);
  const busy = navigation.state === "loading" && navigation.location.pathname === location.pathname;
  const filtered = !!(
    (navigation.formData && nextFilters && !changingShelf ? nextFilters.q : selection.q) ||
    filters.tag ||
    picked.tri ||
    picked.marque.length ||
    picked.famille.length ||
    picked.designer.length ||
    picked.modele ||
    picked.stock
  );
  const familyList = (
    families.length ? families : facets.types.map((type) => ({ type, count: 0 }))
  ).filter((f) => !univers || universeOfCategory(f.type) === univers);

  const brand = filters.vendors.length === 1 ? filters.vendors[0] : "";

  const cardHref = (p: BrowseCard) => p.group
    ? link({ model: p.group.model })
    : `/app/catalogue/${p.numericId}?${[p.variants > 1 && !p.variantTitle ? "" : `variante=${p.variantNumericId}`, devis].filter(Boolean).join("&")}`;

  const shelf = query();
  const more = useFetcher<typeof loader>();
  const user = useRouteLoaderData<typeof import("./app").loader>("routes/app")?.user;
  const userId = user?.id;
  // Ne pas rattacher les pages suivantes à une première page qui a changé.
  const scope = useMemo(
    () => JSON.stringify([userId, shelf, next, items.map((i) => i.id)]),
    [userId, shelf, next, items],
  );
  const [pages, setPages] = useState<(ExtraPage & { key: string }) | null>(null);
  const saved = navigationType === "POP" && userId != null ? recentGrids.get(location.key) : null;
  // Deux entrées avec les mêmes filtres peuvent être descendues à des
  // profondeurs différentes. Un changement de devis remplace la même entrée.
  const current = pages?.key === location.key || navigationType === "REPLACE";
  const extra = current && pages?.scope === scope ? pages : saved?.scope === scope ? saved : null;
  const requested = useRef<string>();
  const pageError = extra?.error ?? null;
  useEffect(() => {
    requested.current = undefined;
    setPages(extra && { ...extra, key: location.key });
  }, [scope, location.key]);
  useEffect(() => {
    const d = more.data;
    const after = d?.filters.after;
    if (!d || more.state !== "idle" || !after || requested.current !== after) return;
    if (shelf !== `?${catalogSearch({ ...d.filters, after: undefined })}`) return;
    // L’erreur fait partie de la grille mémorisée. Sa dernière rangée
    // reste visible au retour de fiche et pendant un changement de devis.
    beforeAppend();
    setPages((p) => {
      const previous = p?.scope === scope ? p.items : items;
      return {
        key: location.key,
        scope,
        items: mergeCatalogPage(previous, d),
        next: d.error ? after : d.next,
        error: d.error,
      };
    });
  }, [more.data, more.state]);
  useEffect(() => {
    if (!extra || userId == null) return;
    recentGrids.delete(location.key);
    recentGrids.set(location.key, extra);
    if (recentGrids.size > 5) recentGrids.delete(recentGrids.keys().next().value!);
  }, [location.key, extra, userId]);
  const cursor = extra ? extra.next : next;
  const loadMore = (manual = false) => {
    // Dédupliquer les notifications de l’observateur, sans bloquer un clic
    // sur le bouton si la requête précédente n’a pas ajouté les produits.
    if (!cursor || more.state !== "idle" || (!manual && requested.current === cursor)) return;
    requested.current = cursor;
    more.load(`/app/catalogue${query(cursor)}`, { flushSync: true });
  };
  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !cursor || pageError) return;
    // Sur deux colonnes, une page de huit produits occupe quatre rangées.
    // Préparer la suite pendant la lecture de la première de ces rangées.
    const narrow = window.matchMedia(`(max-width: ${jeton("--rupture-700")})`).matches;
    const ahead = narrow ? jeton("--taille-1920") : jeton("--taille-1200");
    const io = new IntersectionObserver(
      (entries) => entries.some((e) => e.isIntersecting) && loadMore(),
      { rootMargin: `${ahead} 0px` },
    );
    io.observe(el);
    return () => io.disconnect();
  });
  // Aperçu du catalogue général. L'ouverture est mémorisée comme une page
  // supplémentaire pour retrouver la grille complète au retour d'une fiche.
  const initialCount = choices.enabled ? 8 : 12;
  const preview = !filters.sort && !filtered && !pieces && !univers && !extra && items.length > initialCount;
  const shown = preview ? items.slice(0, initialCount) : extra?.items ?? items;
  const sortChoices: { id: typeof filters.sort; title: string }[] = [
    { id: "", title: tt("Pertinence") },
    { id: "prix-asc", title: tt("Prix croissant") },
    { id: "prix-desc", title: tt("Prix décroissant") },
    { id: "delai", title: tt("Délai le plus court") },
    { id: "finitions", title: tt("Le plus de finitions") },
  ];
  const reset = filtered ? (
    <Link
      to={keepQuote(home)}
      preventScrollReset
      className="catalogue-reset catalogue-head-reset"
      onClick={(event) => {
        if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        // Une sélection faite avant la réponse doit partir de champs vides.
        if (champ.current) champ.current.value = "";
        setPicked({ key: selectionKey, marque: [], famille: [], designer: [], modele: "", stock: false, tri: "" });
      }}
    >
      {tt("Tout effacer")}
    </Link>
  ) : null;

  const filterCount = picked.marque.length + picked.famille.length + picked.designer.length + Number(picked.stock);

  return (
    <>
    <main
      ref={page}
      className="workspace catalogue"
      onClickCapture={(e) => {
        if (!changingQuote || !nextTarget || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
        const link = e.target instanceof Element && e.target.closest<HTMLAnchorElement>("a[href]");
        if (!link || link.target || link.hasAttribute("download")) return;
        const href = link.getAttribute("href");
        if (!href?.startsWith("/app/")) return;
        e.preventDefault();
        afterQuote.current = { href, target: nextTarget };
      }}
    >
      <header className="catalogue-head">
        <h1>{brand || tagLabel(filters.tag) || (pieces ? tt("Pièces détachées") : univers ? UNIVERSE_LABELS[univers] : tt("Catalogue"))}</h1>
        {brand && related > 0 && (
          <Link className="related-quotes" to={brandQuotesHref(brand)}>{tt("Devis liés")} · {related}</Link>
        )}
        {reset}
        <ChoiceLists choices={choices} target={linkedQuote ? String(linkedQuote) : null} />
        <CataloguePriceMenu returnTo={withFilters} setError={setMenuError} />
      </header>
      <nav className="catalogue-shelves" aria-label={tt("Rayons du catalogue")}>
        <Link
          to={keepQuote("/app/catalogue")}
          aria-current={pieces || univers ? undefined : "page"}
          prefetch="intent"
        >
          {tt("Tout")}
        </Link>
        {UNIVERSES.map((u) => (
          <Link
            key={u}
            to={keepQuote(`/app/catalogue?univers=${u}`)}
            aria-current={univers === u ? "page" : undefined}
            prefetch="intent"
          >
            {UNIVERSE_LABELS[u]}
          </Link>
        ))}
        {showSparePartsNav(user) && (
          <Link
            to={keepQuote("/app/catalogue?rayon=pieces")}
            aria-current={pieces ? "page" : undefined}
            prefetch="intent"
          >
            {tt("Pièces détachées")}
          </Link>
        )}
      </nav>
      {demo && <p className="demo-ribbon">{tt("Démonstration · catalogue fictif")}</p>}
      <Form
        method="get"
        className="catalogue-filters"
        onSubmit={(e) => {
          e.preventDefault();
          filter(e.currentTarget, "q");
        }}
      >
        {filters.tag && <input type="hidden" name="tag" value={filters.tag} />}
        {target && <input type="hidden" name={QUOTE_PARAM} value={target} />}
        {pieces && <input type="hidden" name="rayon" value="pieces" />}
        {univers && <input type="hidden" name="univers" value={univers} />}
        <Input
          name="q"
          type="search"
          aria-label={pieces ? tt("Rechercher une pièce détachée") : tt("Rechercher")}
          placeholder={aideLongue}
          ref={champ}
          defaultValue={filters.q}
          onChange={(e) => filter(e.currentTarget.form!, "q", 250)}
        />
        <button type="button" className="filter-disclosure" aria-controls="catalogue-options" aria-expanded={advanced}
          onClick={() => setAdvanced(!advanced)}>
          <SlidersHorizontal size={16} aria-hidden="true" />
          <span>{tt("Filtres")}<span aria-hidden={!filterCount}> · {filterCount}</span></span>
        </button>
        <div className="catalogue-sort">
          <input type="hidden" name="tri" value={picked.tri} />
          <DockMenu kind="sort" label={tt("Trier par")} title={tt("Trier par")}
            current={sortChoices.find((choice) => choice.id === picked.tri)?.title}
            value={picked.tri} choices={sortChoices} setError={setMenuError}
            onChange={(sort) => {
              const choice = sortChoices.find((item) => item.id === sort);
              if (choice) pick("tri", { tri: choice.id });
            }}
          />
        </div>
        <div id="catalogue-options" hidden={!advanced}>
        <Picker
          name="marque"
          compact={tt("Marques")}
          all="Toutes les marques"
          plural="marques"
          options={facets.vendors.map((v) => ({ value: v, count: 0 }))}
          selected={picked.marque}
          onChange={(marque) => pick("marque", { marque, modele: "" })}
        />
        <Picker
          name="famille"
          compact={tt("Catégories")}
          all="Toutes les catégories"
          plural="catégories"
          options={familyList.map((f) => ({
            value: f.type,
            count: f.count,
            group: groupOf(f.type),
            keywords: facets.keywords?.[f.type],
          }))}
          selected={picked.famille}
          onChange={(famille) => pick("famille", { famille })}
          disabled={!picked.famille.length && !familyList.length}
          hint={tt("Pas de catégorie à choisir")}
        />
        <Picker
          className="picker-designer"
          name="designer"
          compact={tt("Designers")}
          all={waitingForDesigners ? "Chargement…" : "Tous les designers"}
          plural="designers"
          options={designerOptions.map((d) => ({ value: d.name, count: d.count }))}
          selected={picked.designer}
          onChange={(designer) => pick("designer", { designer })}
          disabled={!designerOptions.length && !picked.designer.length}
          hint={waitingForDesigners ? tt("Chargement…")
            : lazyDesigners && designerData?.designers === null
              ? tt("Connexion interrompue. Vérifiez votre réseau, puis réessayez.")
              : tt("Aucun designer pour cette sélection")}
        />
        {picked.modele && <input type="hidden" name="modele" value={picked.modele} />}
        {!pieces && (
          <label className="catalogue-instock-toggle">
            <Checkbox
              name="stock"
              value="1"
              checked={picked.stock}
              defaultChecked={picked.stock}
              onCheckedChange={(stock) => pick("stock", { stock: stock === true })}
            />
            {tt("En stock")}
          </label>
        )}
        </div>
      </Form>
      {brand && !model && !filters.q && !filters.types.length && familyList.length > 1 && (
        <nav className="related-paths" aria-label={tt("Catégories")}>
          {familyList.slice(0, 5).map((family) => (
            <Link key={family.type} to={keepQuote(`/app/catalogue?${catalogSearch({ ...filters, types: [family.type], after: undefined })}`)}>
              {family.type} · {family.count}
            </Link>
          ))}
        </nav>
      )}
      {model && (
        <nav className="catalogue-model" aria-label={tt("Versions du modèle")}>
          <Link to={link({ model: "" })} className="text-button">
            {tx("← Tous les modèles {v1}", { v1: filters.vendors.join(", ") })}
          </Link>
          <h2>{tidy(model.title)}</h2>
          <p>
            {(model.count > 1 ? tx("{count} versions, une fiche chacune", { count: model.count }) : tx("{count} version, une fiche chacune", { count: model.count }))}
          </p>
        </nav>
      )}
      {!model && total && items.length > 0 && total.products > total.models && (
        <p className="catalogue-count" role="status">
          {(total.models > 1 ? tx("{models} modèles · {products} fiches", { models: total.models, products: total.products }) : tx("{models} modèle · {products} fiches", { models: total.models, products: total.products }))}
        </p>
      )}
      {corrected && (
        <p className="catalogue-hint" role="status">
          {tx("Rien pour « {q} ». Résultats pour {gras}.", { q: filters.q, gras: <b>{corrected}</b> })}
        </p>
      )}
      {hint && (
        <p className="catalogue-hint">
          {tx("Vouliez-vous dire {lien} ?", { lien: <Link to={link({ q: hint })}>{hint}</Link> })}
        </p>
      )}
      {elsewhere > 0 && (
        <p className="catalogue-elsewhere" role="status">
          {pieces
            ? (elsewhere > 1 ? tt("{v1} autres produits pour « {q} ».", { v1: elsewhere >= 1000 ? tt("Plus de 1 000") : elsewhere, q: filters.q }) : tt("{v1} autre produit pour « {q} ».", { v1: elsewhere, q: filters.q }))
            : (elsewhere > 1 ? tt("{v1} pièces détachées pour « {q} ».", { v1: elsewhere >= 1000 ? tt("Plus de 1 000") : elsewhere, q: filters.q }) : tt("{v1} pièce détachée pour « {q} ».", { v1: elsewhere, q: filters.q }))}{" "}
          <Link to={keepQuote(otherShelf)}>{pieces ? tt("Voir dans le catalogue") : tt("Voir les pièces détachées")}</Link>
        </p>
      )}
      {error && (
        <p role="alert" className="error">
          {tt(error)}
        </p>
      )}
      {(openQuote || quotes.length > 0) && (
        <div
          className={`catalogue-dock${dragCard ? " dragging" : ""}`}
          role="region"
          aria-label={tt("Devis en cours")}
        >
          <div className="dock-pick dock-pick-quote">
            <DockMenu
              kind="quote"
              setError={setMenuError}
              title={tt("Changer de devis")}
              label={tt("Projet")}
              current={openQuote?.title}
              placeholder={tt("Choisir…")}
              value={openQuote ? String(openQuote.id) : ""}
              onChange={(id) => {
                if (id !== String(openQuote?.id) || changingQuote) chooseQuote(Number(id));
              }}
              clear={openQuote ? () => chooseQuote(null) : undefined}
              choices={[
                ...(openQuote ? [{
                  id: String(openQuote.id),
                  title: openQuote.title,
                  detail: [selectedQuote?.customer, selectedQuote?.number, money(openQuote.total) + " HTVA"]
                    .filter(Boolean)
                    .join(" · "),
                }] : []),
                ...otherQuotes.map((q) => ({
                  id: String(q.id),
                  title: q.title,
                  detail: [q.customer, q.number].filter(Boolean).join(" · "),
                })),
              ]}
            />
          </div>
          {openQuote && openQuote.sections.length > 0 && (
            <div className="dock-pick dock-pick-room">
              <DockMenu
                kind="room"
                setError={setMenuError}
                title={tt("Changer de pièce")}
                label={tt("Pièce")}
                current={room?.title || tt("Choisir à l’ajout")}
                disabled={addingBlocked}
                value={room?.id || "project"}
                onChange={(id) => chooseRoom(id === "project" ? "" : id)}
                choices={[{ id: "project", title: tt("Choisir à l’ajout"), detail: tt("Tout le projet") },
                  ...openQuote.sections.map((section) => ({
                  id: section.id,
                  title: section.title,
                  detail: section.groups.length
                    ? (section.groups.length > 1 ? tt("{length} produits", { length: section.groups.length }) : tt("{length} produit", { length: section.groups.length }))
                    : tt("Vide"),
                }))]}
              />
            </div>
          )}
          <span className="dock-status" role="status">
            {dragCard && openQuote ? (
              <span className="dock-hint">
                {tx("Déposez {gras} dans une pièce, à droite.", { gras: <b>{dragCard.title}</b> })}
              </span>
            ) : added ? (
              adder.state !== "idle" ? (
                <>{tx("Ajout de {title}…", { title: added.title })}</>
              ) : adder.data?.error ? (
                <span className="dock-error">{tt(adder.data.error)}</span>
              ) : undoer.state !== "idle" ? (
                <>{tt("Annulation…")}</>
              ) : null
            ) : openQuote ? null : (
              <span className="dock-hint">
                {tt("Vous pouvez aussi choisir le devis au moment de l’ajout.")}
              </span>
            )}
          </span>
          {openQuote && (
            <span className="dock-total">
              <strong
                className={totalBump ? (totalBump % 2 ? "is-change" : "is-change-bis") : undefined}
              >
                <ChiffresRoulants texte={money(openQuote.total)} />
              </strong>
              <small>{tt("HTVA")}</small>
            </span>
          )}
          {openQuote && !dockTarget ? (
            <button type="button" disabled className="button primary dock-open">
              {tx("Ouvrir{el}", { el: <span className="dock-suffix">{tt("le devis")}</span> })}
            </button>
          ) : openQuote && (
            <Link to={`/app/quotes/${dockTarget}`} className="button primary dock-open">
              {tx("Ouvrir{el}", { el: <span className="dock-suffix">{tt("le devis")}</span> })}
            </Link>
          )}
        </div>
      )}
      {!openQuote && !quotes.length && added && adder.state === "idle" && adder.data?.error && (
        <p role="alert" className="error">{tt(adder.data.error)}</p>
      )}
      {pieces && showSparePartsNav(user) && choices.canQuote && (
        <div className="service-note">
          <span>{tt("Vous parcourez toutes les pièces détachées. Seules celles que vous ajoutez figurent au devis.")}</span>
          <Link to={keepQuote(`/app/demandes?type=autre&piece=${encodeURIComponent(filters.q || "")}`)}>{tt("Demander une pièce introuvable")}</Link>
        </div>
      )}
      {items.length > 0 && stocked && !pieces && (
        <p className="catalogue-stock-note">
          <span className="stock-note-long">{tt("En stock au magasin d’Uccle. Quantité confirmée au devis.")}</span>
          <span className="stock-note-short">{tt("Stock d’Uccle, quantité confirmée au devis.")}</span>
        </p>
      )}
      {shown.length ? (
        <div key={shelf} className="catalogue-results">
          <CatalogueGrid
            className={openQuote && !addingBlocked ? "can-drag" : undefined}
            aria-busy={busy}
          >
            {shown.map((p, rank) => (
              <li
                key={p.id}
                data-reprise={pageError && rank === shown.length - 1 ? "" : undefined}
                className={`catalogue-item${dragCard?.id === p.id ? " is-dragging" : ""}`}
                onDragStart={(e) => {
                  if (addingBlocked) return e.preventDefault();
                  if (!openQuote || p.group) return;
                  e.dataTransfer.effectAllowed = "copy";
                  const qty = e.currentTarget.querySelector<HTMLInputElement>('input[name="qty"]')?.value;
                  dragRef.current = { ...p, qty };
                  showDragPreview(e, e.currentTarget, p.title);
                  setDragCard(dragRef.current);
                }}
                onDragEnd={() => {
                  dragRef.current = null;
                  setDragCard(null);
                  setDropKey("");
                }}
              >
                {choices.canQuote && !p.group && (
                  // Avant le chargement du script, le serveur ouvre la fiche pour confirmer les choix.
                  <Form
                    method="post"
                    action={`/app/catalogue/${p.numericId}`}
                    className="catalogue-add-form"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void quickAdd(p, undefined, undefined, String(new FormData(e.currentTarget).get("qty") || 1));
                    }}
                  >
                    <input type="hidden" name="variant" value={p.id} />
                    {choices.enabled ? <Quantity title={p.title} /> : <input type="hidden" name="qty" value="1" />}
                    <input type="hidden" name="quote" value={openQuote?.id ?? NO_QUOTE} />
                    <input type="hidden" name="placement" value={room ? `section:${room.id}` : "end"} />
                    {choices.enabled && !room && <input type="hidden" name="room" value="project" />}
                    <input type="hidden" name="retour" value={`/app/catalogue${location.search}`} />
                    <button
                      // Le « + » devient une coche le temps du bandeau « Ajouté »
                      // (mouvement.css) : les deux signes sont là, l'un remplace l'autre.
                      className={`catalogue-add${addedHere === p.numericId ? " is-ajoute" : ""}`}
                      aria-label={choices.enabled || !openQuote
                        ? [addedHere === p.numericId ? tt("Ajouté") : tt("Ajouter au devis"), p.title, openQuote?.title, room?.title].filter(Boolean).join(" · ")
                        : tt("Ajouter {title} au devis {title_}", { title: p.title, title_: openQuote.title })}
                      title={lastRoom ? tt("Ajouter dans {lastRoom}", { lastRoom }) : tt("Ajouter au devis")}
                      disabled={addingBlocked || adder.state !== "idle"}
                    >
                      {choices.enabled && <span className="card-add-label" title={tt("Ajouter au devis")}>
                        <FilePlus2 size={16} aria-hidden="true" />{addedHere === p.numericId ? tt("Ajouté") : tt("Ajouter")}
                      </span>}
                      <span aria-hidden="true" className="catalogue-add-signe">
                        +
                      </span>
                      <svg aria-hidden="true" className="catalogue-add-coche" viewBox="0 0 20 20">
                        <path d="M5.5 10.5l3 3 6-7" />
                      </svg>
                    </button>
                  </Form>
                )}
                {!p.group && <ProductChoices choices={choices} id={p.numericId} title={p.title} />}
                {!choices.canQuote && !p.group && choices.enabled && (
                  <Link className="card-choose" to={cardHref(p)}>
                    {tt("Voir la fiche")}
                  </Link>
                )}
                <Link
                  className={p.group ? "catalogue-card is-group" : "catalogue-card"}
                  to={cardHref(p)}
                  draggable={p.group || addingBlocked ? false : undefined}
                  viewTransition={!p.group}
                  onClick={p.group ? undefined : nommerPhoto}
                >
                  <div className="catalogue-photo">
                    {choices.enabled && !p.group && !!p.mediaCount && (
                      <span className="media-count" title={tt("Photos et vidéos")}>
                        <Images size={14} aria-hidden="true" />{p.mediaCount}
                      </span>
                    )}
                    {p.group && (
                      <span className="catalogue-versions">{tx("{count} versions", { count: p.group.count })}</span>
                    )}
                    {p.image ? (
                      <img
                        ref={marquerChargee}
                        src={sized(p.image, 600)}
                        srcSet={widths(p.image, [300, 450, 600])}
                        sizes={`(max-width: ${jeton("--rupture-820")}) ${jeton("--taille-46vw")}, ${jeton("--taille-300")}`}
                        alt={p.imageAlt}
                        loading={rank < 2 ? "eager" : "lazy"}
                        {...(rank < 2 && { fetchpriority: "high" })}
                      />
                    ) : (
                      <span className="catalogue-nophoto">
                        <small>{tt("Photo à venir")}</small>
                      </span>
                    )}
                  </div>
                  <div className="catalogue-meta">
                    <CatalogueTitle title={p.title} />
                    <span className="catalogue-row">
                      <span
                        className="catalogue-finish"
                        title={p.group ? p.group.versions.join(", ") : undefined}
                      >
                        {p.variants > 1 && (filters.sort === "finitions" || (!p.group && !p.variantTitle))
                          ? tt("{variants} finitions", { variants: p.variants })
                          : p.group?.versions.join(", ") ?? p.variantTitle}
                      </span>
                      <span className="catalogue-price">
                        <CataloguePrice cents={p.minPrice} from={p.maxPrice > p.minPrice} reserveViews />
                      </span>
                    </span>
                    {stocked ? (
                      <small className="catalogue-lead catalogue-instock">{tt("En stock")}</small>
                    ) : choices.enabled && !p.group && (
                      <small className="catalogue-lead" title={p.leadTime ? translateLead(lang, p.leadTime) : tt("Délai à confirmer")}>
                        <Truck size={15} aria-hidden="true" />
                        {p.leadTime ? translateLead(lang, p.leadTime.replace(/^Délai marque : /, "")) : tt("À confirmer")}
                      </small>
                    )}
                  </div>
                </Link>
                <Link className="brand-link" to={keepQuote(brandHref(p.vendor, { pieces }))} draggable={false}>{p.vendor}</Link>
              </li>
            ))}
          </CatalogueGrid>
          {/* Le bouton de chaque page cède sa place aux produits demandés. */}
          {preview ? (
            <ListActions>
              <Button variant="secondary" type="button" onClick={(event) => {
                beforeAppend();
                setPages({ scope, key: location.key, items, next, error: null });
                if (event.detail === 0) {
                  requestAnimationFrame(() => {
                    page.current?.querySelectorAll<HTMLAnchorElement>(".catalogue-item .catalogue-card")[initialCount]?.focus();
                  });
                }
              }}>
                {tt("Voir plus")}
              </Button>
            </ListActions>
          ) : cursor && (
            <div key={cursor} className="catalogue-more" ref={sentinel}>
              <MoreProducts loading={more.state !== "idle"} error={pageError} load={() => loadMore(true)} />
            </div>
          )}
        </div>
      ) : busy ? (
        <CatalogueSkeleton />
      ) : (
        !error && (
          <div className="empty-state">
            <h2>{pieces && !filtered ? tt("Aucune pièce détachée disponible") : tt("Aucun produit trouvé")}</h2>
            {filtered && <p>{tt("Retirez un filtre ou changez de mot.")}</p>}
            {filters.q && (
              <p className="muted">
                {tx("Une marque vous manque ? {lien}", {
                  lien: (
                    <Link to="/app/marques#demander">
                      {tt("Dites-le-nous")}
                    </Link>
                  ),
                })}
              </p>
            )}
            {filtered && (
              <Link to={keepQuote(home)} preventScrollReset className="button">
                {pieces
                  ? tt("Voir toutes les pièces détachées")
                  : univers === "mobilier"
                    ? tt("Voir tout le mobilier")
                    : univers === "luminaires"
                      ? tt("Voir tous les luminaires")
                      : univers === "objets"
                      ? tt("Voir tous les objets")
                      : tt("Voir tout le catalogue")}
              </Link>
            )}
          </div>
        )
      )}
      {openQuote && (
        <aside
          className={`drop-panel${dragCard ? " open" : ""}`}
          aria-hidden={!dragCard}
        >
          <header>
            <small>{tx("Déposer dans {title}", { title: openQuote.title })}</small>
            {dragCard && <strong>{dragCard.title}</strong>}
          </header>
          {openQuote.sections.map((section) => (
            <section
              key={section.id}
              className={dropKey === `s:${section.id}` ? "over" : ""}
              {...dropZone(`s:${section.id}`, `section:${section.id}`, tt("dans {room}", { room: section.title }))}
            >
              <h3>{section.title}</h3>
              <p className="drop-hint">{tt("Nouveau produit dans cette pièce")}</p>
              {section.groups.map((g) => (
                <div
                  key={g.id}
                  className={`drop-group${dropKey === `g:${g.id}` ? " over" : ""}`}
                  {...dropZone(`g:${g.id}`, `alternative:${g.id}`, tt("en variante de {name}", { name: g.name }))}
                >
                  {g.image ? <img src={sized(g.image, 96)} alt="" /> : <span className="thumb" />}
                  <span>
                    {g.name}
                    <small>{tt("Variante")}</small>
                  </span>
                </div>
              ))}
            </section>
          ))}
          {openQuote.sections.length === 0 && (
            <section
              className={dropKey === "end" ? "over" : ""}
              {...dropZone("end", "end", tt("au devis"))}
            >
              <h3>{tt("Devis vide")}</h3>
              <p className="drop-hint">{tt("Déposer ici pour commencer")}</p>
            </section>
          )}
          {openQuote.sections.some((s) => s.groups.length > 0) && (
            <section
              className={`drop-option${dropKey === "option" ? " over" : ""}`}
              {...dropZone("option", "option", tt("en option"))}
            >
              <h3>{tt("En option")}</h3>
              <p className="drop-hint">{tt("Le client peut ajouter cette option ou la laisser de côté.")}</p>
            </section>
          )}
        </aside>
      )}
    </main>
    {menuError && (
      <p className="error fixed inset-x-4 bottom-24 z-(--plan-100) mx-auto max-w-sm" role="alert" {...dismissError}>
        {tt("Connexion interrompue. Vérifiez votre réseau, puis réessayez.")}
      </p>
    )}
    <FinishChooserHost />
    </>
  );
}
