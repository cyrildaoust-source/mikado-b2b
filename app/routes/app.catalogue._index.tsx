import { NavTabs } from "~/components/ui/nav-tabs";
import { tidy } from "../domain/typography";
import { useAutoDismiss } from "../components/useAutoDismiss";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Form,
  Link,
  data,
  useFetcher,
  useLoaderData,
  useLocation,
  useNavigation,
  useSubmit,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
  type ShouldRevalidateFunctionArgs,
} from "react-router";
import { catalogReadOnly, context, ownerScope } from "../services/context.server";
import {
  currentQuotePanel,
  quotePanel,
  rememberQuote,
} from "../services/current-quote.server";
import { openQuotes } from "../services/catalog-quote.server";
import { readForm } from "../services/form.server";
import {
  brandFamilies,
  catalogFacets,
  listCatalog,
  otherShelfCount,
} from "../services/catalog.server";
import { browseBrands, globalHint, type BrowseCard } from "../services/catalog-index.server";
import { loadUsualLeadTimes, withUsualLead } from "../services/lead-times.server";
import { shelfOf } from "../domain/spare-parts";
import { money } from "../domain/format";
import { sized, widths } from "../components/catalog/image";
import { FilterChips, type Chip } from "../components/lists/Filters";
import { SearchField } from "~/components/ui/search-field";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "~/components/ui/empty";
import { ChevronDownIcon, CircleIcon, ChevronsUpDownIcon, ChevronUpIcon, SearchXIcon } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "~/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "~/components/ui/command";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import { groupOf, UNIVERSE_LABELS, UNIVERSES, universeOf, universeOfCategory } from "../domain/categories";
import { chooseFinish } from "../components/catalog/FinishChooser";
import { PriceViewMenu } from "../components/PriceViewMenu";
import { CataloguePrice } from "../components/ProPrice";
import { pageTitle } from "../domain/brand";
import { readRoom, saveRoom } from "../lib/room-choice";
import { useScrollHint } from "../lib/scroll-hint";
import { marquerChargee, nommerPhoto, useChangement } from "../lib/mouvement";
import { ChiffresRoulants } from "../components/ChiffresRoulants";
import { useT } from "../i18n/react";
import { Input } from "~/components/ui/input";
import { Button } from "~/components/ui/button";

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

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  // Compte Mikado Deco : catalogue en consultation, sans devis ouvert ni
  // ajout rapide (Cyril, 13/12/2026).
  const readOnly = catalogReadOnly(c);
  const u = new URL(request.url),
    filters = {
      vendors: [...new Set(u.searchParams.getAll("marque"))]
        .map((v) => v.slice(0, 150))
        .filter(Boolean)
        .slice(0, 30),
      type: "",
      types: [...new Set(u.searchParams.getAll("famille"))]
        .map((t) => t.slice(0, 150))
        .filter(Boolean)
        .slice(0, 30),
      designers: [...new Set(u.searchParams.getAll("designer"))]
        .map((d) => d.slice(0, 150))
        .filter(Boolean)
        .slice(0, 30),
      model: (u.searchParams.get("modele") || "").slice(0, 200),
      q: (u.searchParams.get("q") || "").slice(0, 150),
      after: u.searchParams.get("apres") || undefined,
      // Pièces détachées : un catalogue à part (Cyril, 10/12/2026).
      rayon: shelfOf(u.searchParams.get("rayon")),
      // En stock : une case des filtres (Cyril, 11/12/2026), pièces détachées à part.
      enStock:
        u.searchParams.get("stock") === "1" &&
        shelfOf(u.searchParams.get("rayon")) !== "pieces",
      // Mobilier, luminaires ou objets (Cyril, 11/12/2026) ; sans univers, tout le catalogue.
      univers:
        shelfOf(u.searchParams.get("rayon")) === "pieces"
          ? undefined
          : universeOf(u.searchParams.get("univers")),
    };
  try {
    // Devis ouvert : permet l'ajout rapide depuis une carte (action de la fiche produit).
    // Page suivante du défilement : seule la liste sert, le reste est déjà affiché.
    const page = !!filters.after;
    // Une marque choisie : sa liste entière est lue une fois, puis recherche
    // tolérante (accents, pluriels, fautes, designer, mots anglais), catégories,
    // designers et une carte par modèle (versions groupées). Sans marque, la
    // recherche reste celle de Shopify.
    const browse = filters.vendors.length > 0;
    const shopify = (f: typeof filters) =>
      listCatalog(c.admin, f).then((l) => ({
        ...l,
        items: l.items as BrowseCard[],
        families: null as { type: string; count: number }[] | null,
        designers: [] as { name: string; count: number }[],
        model: null as { title: string; count: number } | null,
        total: null as { models: number; products: number } | null,
        hint: null as string | null,
      }));
    const read = async (f: typeof filters) => {
      if (!browse) return shopify(f);
      const b = await browseBrands(c.admin, f);
      // Une référence (« 09-123-45 ») n'est pas dans la liste de la marque :
      // la recherche Shopify, qui lit les références, prend le relais.
      if (f.q && !b.items.length && !f.after && !f.model) {
        const s = await shopify(f).catch(() => null);
        if (s?.items.length) return { ...s, families: b.families, designers: b.designers };
      }
      return b;
    };
    const [first, facets, families, quotes, openQuote, elsewhere, usual] = await Promise.all([
      read(filters),
      page ? { vendors: [], types: [], keywords: {} as Record<string, string[]> } : catalogFacets(c.admin),
      page || browse
        ? null
        : brandFamilies(c.admin, filters.vendors, filters.rayon, filters.enStock).catch(() => []),
      page || readOnly ? [] : openQuotes(c.shop, ownerScope(c)).catch(() => []),
      page || readOnly
        ? null
        : currentQuotePanel(request, c.shop, ownerScope(c)).catch(() => null),
      page || filters.enStock ? 0 : otherShelfCount(c.admin, filters).catch(() => 0),
      loadUsualLeadTimes(),
    ]);
    // Rien pour le mot tapé : le mot connu le plus proche (« nogushi » → « noguchi »)
    // est cherché à sa place, et la page le dit.
    const hint =
      filters.q && !first.items.length && !page
        ? (first.hint ??
          (!browse
            ? await globalHint(c.admin, filters.q, [...facets.vendors, ...facets.types]).catch(() => null)
            : null))
        : null;
    const list = hint ? await read({ ...filters, q: hint }) : first;
    const corrected = hint && list.items.length ? hint : null;
    return {
      ...list,
      // Sans délai publié par la marque : son délai habituel, en estimation
      // (Cyril, 11/12/2026).
      items: withUsualLead(list.items, usual),
      hint: corrected ? null : hint,
      corrected,
      facets,
      families: list.families ?? families ?? [],
      filters,
      openQuote,
      quotes: quotes.slice(0, 8),
      elsewhere,
      demo: c.demo,
      error: null,
    };
  } catch {
    return {
      items: [],
      next: null,
      facets: { vendors: [], types: [], keywords: {} as Record<string, string[]> },
      families: [] as { type: string; count: number }[],
      designers: [] as { name: string; count: number }[],
      model: null as { title: string; count: number } | null,
      total: null as { models: number; products: number } | null,
      hint: null as string | null,
      corrected: null as string | null,
      filters,
      openQuote: null,
      quotes: [] as { id: number; title: string; customer: string; number: string }[],
      elsewhere: 0,
      demo: c.demo,
      error: "Catalogue indisponible pour le moment. Réessayez dans un instant.",
    };
  }
}

// Choisir le devis sur lequel on travaille depuis le catalogue (ou le fermer).
export async function action({ request }: ActionFunctionArgs) {
  const c = await context(request);
  if (catalogReadOnly(c))
    return { ok: false, error: "Le compte Mikado Deco consulte le catalogue sans devis." };
  const form = await readForm(request);
  if (form.get("intent") === "close")
    return data({ ok: true }, { headers: { "Set-Cookie": await rememberQuote(null) } });
  const id = Number(form.get("quote"));
  const panel = Number.isSafeInteger(id)
    ? await quotePanel(c.shop, id, ownerScope(c))
    : null;
  if (!panel) return { ok: false, error: "Ce devis n'est plus modifiable." };
  return data({ ok: true }, { headers: { "Set-Cookie": await rememberQuote(panel.id) } });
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
  formMethod,
  formAction,
  defaultShouldRevalidate,
}: ShouldRevalidateFunctionArgs) {
  // Filtres, recherche et navigation (GET) : rechargement normal.
  if (!formMethod || formMethod.toUpperCase() === "GET")
    return defaultShouldRevalidate;
  if (!formAction?.startsWith("/app/catalogue")) return false;
  const fetcher =
    currentUrl.searchParams.has("apres") || currentUrl.searchParams.has("index");
  return !fetcher && defaultShouldRevalidate;
}
export default function Catalogue() {
  const { t: tt, tx } = useT();
  const shelvesRef = useScrollHint<HTMLElement>();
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
    demo,
    error,
  } = useLoaderData<typeof loader>();
  const pieces = filters.rayon === "pieces";
  const stocked = filters.enStock;
  const univers = filters.univers;
  const home = pieces
    ? "/app/catalogue?rayon=pieces"
    : univers
      ? `/app/catalogue?univers=${univers}`
      : "/app/catalogue";
  // Même recherche dans l'autre rayon.
  const otherShelf = (() => {
    const p = new URLSearchParams();
    if (!pieces) p.set("rayon", "pieces");
    if (filters.q) p.set("q", filters.q);
    filters.vendors.forEach((v) => p.append("marque", v));
    return `/app/catalogue?${p}`;
  })();
  const chooser = useFetcher<{ ok: boolean; error?: string }>();
  const chooseQuote = (id: number | null) =>
    chooser.submit(
      id === null ? { intent: "close" } : { intent: "use", quote: String(id) },
      { method: "post", action: "/app/catalogue?index" },
    );
  const otherQuotes = quotes.filter((q) => q.id !== openQuote?.id);
  const [pickQuote, setPickQuote] = useState(false);
  // Ajout rapide au devis ouvert (dernière pièce), puis « Annuler ».
  const adder = useFetcher<{ ok?: string; error?: string; quote?: number; line?: string }>();
  const undoer = useFetcher<{ ok?: string; error?: string }>();
  const [added, setAdded] = useState<{ title: string; product: string; where: string } | null>(null);
  // Pièce où « + » ajoute : celle choisie dans la barre du bas, sinon la
  // dernière du devis.
  const [roomId, setRoomId] = useState("");
  useEffect(() => {
    setRoomId(openQuote ? readRoom(openQuote.id) : "");
  }, [openQuote?.id]);
  const room =
    openQuote?.sections.find((s) => s.id === roomId) ?? openQuote?.sections.at(-1);
  const lastRoom = room?.title || "";
  const chooseRoom = (id: string) => {
    if (!openQuote) return;
    setRoomId(id);
    saveRoom(openQuote.id, id);
  };
  type Card = { id: string; numericId: string; title: string; variants: number };
  const quickAdd = async (
    p: Card,
    placement = room ? `section:${room.id}` : "end",
    where = lastRoom ? `dans ${lastRoom}` : "",
  ) => {
    if (!openQuote) return;
    // Plusieurs finitions : on choisit avant d'ajouter, comme sur la fiche.
    const variant =
      p.variants > 1
        ? await chooseFinish({
            numericId: p.numericId,
            title: p.title,
            variantId: p.id,
            action: where ? `Ajouter ${where}` : "Ajouter au devis",
          })
        : p.id;
    if (!variant) return;
    setAdded({ title: p.title, product: p.numericId, where });
    adder.submit(
      { variant, qty: "1", quote: String(openQuote.id), placement },
      { method: "post", action: `/app/catalogue/${p.numericId}` },
    );
  };
  // Glisser une carte vers le devis ouvert : un panneau de dépôt apparaît
  // pendant le geste, avec les pièces et les produits du devis.
  const [dragCard, setDragCard] = useState<Card | null>(null);
  // Barre du devis repliable (relecture 5, défaut 1) : choix gardé d'une page
  // à l'autre. Dépliée, elle montre les noms entiers ; sa hauteur réelle
  // réserve la place sous la grille (--dock-h).
  const [folded, setFolded] = useState(false);
  useEffect(() => {
    try {
      // Téléphone : repliée par défaut sur une ligne (total, « Ouvrir »), la
      // grille garde sa place ; un toucher la déplie (relecture 6, défaut 5).
      const saved = localStorage.getItem("mikado-barre-devis");
      setFolded(saved ? saved === "repliee" : window.matchMedia("(max-width: 700px)").matches);
    } catch {}
  }, []);
  const fold = (next: boolean) => {
    setFolded(next);
    try {
      localStorage.setItem("mikado-barre-devis", next ? "repliee" : "ouverte");
    } catch {}
  };
  const dockRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const dock = dockRef.current;
    const page = dock?.closest<HTMLElement>(".catalogue");
    if (!dock || !page || typeof ResizeObserver === "undefined") return;
    const set = () => page.style.setProperty("--dock-h", `${Math.ceil(dock.getBoundingClientRect().height)}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(dock);
    return () => ro.disconnect();
  });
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
      if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropKey("");
    },
    onDrop: (e: React.DragEvent) => {
      const card = dragRef.current;
      if (!card) return;
      e.preventDefault();
      e.stopPropagation();
      void quickAdd(card, placement, where);
      dragRef.current = null;
      setDragCard(null);
      setDropKey("");
    },
  });
  const undo = () => {
    if (!added || !adder.data?.line || !openQuote) return;
    undoer.submit(
      { intent: "undo", quote: String(openQuote.id), line: adder.data.line },
      { method: "post", action: `/app/catalogue/${added.product}` },
    );
  };
  useEffect(() => {
    if (undoer.data?.ok) setAdded(null);
  }, [undoer.data]);
  // Le bandeau « … ajouté · Annuler » reste 10 s, en pause sous la souris.
  const totalBump = useChangement(openQuote?.total);
  const addedPause = useAutoDismiss(
    added && adder.state === "idle" && adder.data?.ok ? adder.data : null,
    () => setAdded(null),
  );
  // Carte dont le produit vient d'entrer au devis : son « + » montre une coche.
  const addedHere = added && adder.state === "idle" && adder.data?.ok ? added.product : "";
  // Chaque filtre s'applique tout de suite : pas de bouton « Afficher ».
  const submit = useSubmit(),
    timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(timer.current), []);
  const apply = (form: HTMLFormElement, delay = 0) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => submit(form, { replace: true }), delay);
  };
  const query = (apres?: string) => {
    const p = new URLSearchParams();
    if (pieces) p.set("rayon", "pieces");
    if (univers) p.set("univers", univers);
    if (stocked) p.set("stock", "1");
    if (filters.q) p.set("q", filters.q);
    filters.vendors.forEach((v) => p.append("marque", v));
    filters.types.forEach((t) => p.append("famille", t));
    filters.designers.forEach((d) => p.append("designer", d));
    if (filters.model) p.set("modele", filters.model);
    if (apres) p.set("apres", apres);
    return `?${p}`;
  };
  /** Adresse du catalogue avec une autre recherche ou un modèle ouvert. */
  const link = (change: { q?: string; model?: string }) => {
    const p = new URLSearchParams();
    if (pieces) p.set("rayon", "pieces");
    if (univers) p.set("univers", univers);
    if (stocked) p.set("stock", "1");
    const q = change.q ?? (change.model ? "" : filters.q);
    if (q) p.set("q", q);
    filters.vendors.forEach((v) => p.append("marque", v));
    if (change.model === undefined || !change.model) {
      filters.types.forEach((t) => p.append("famille", t));
      filters.designers.forEach((d) => p.append("designer", d));
    }
    if (change.model) p.set("modele", change.model);
    return `/app/catalogue?${p}`;
  };
  const busy = useNavigation().state === "loading";
  const filtered = !!(
    filters.q ||
    filters.vendors.length ||
    filters.types.length ||
    filters.designers.length ||
    filters.model ||
    stocked
  );
  // Catégories des marques choisies (avec leur nombre), sinon toutes ; dans un
  // univers, les siennes seulement.
  const familyList = (
    families.length ? families : facets.types.map((type) => ({ type, count: 0 }))
  ).filter((f) => !univers || universeOfCategory(f.type) === univers);
  const several = (list: string[], plural: string) =>
    list.length === 0 ? null : list.length === 1 ? list[0] : `${list.length} ${tt(plural)}`;
  const chips: Chip[] = [
    {
      label: tt("Marque"),
      value: several(filters.vendors, "marques"),
      params: ["marque"],
      multiple: true,
      // Catégories, designers et modèle dépendent des marques : on repart de tous.
      clears: ["famille", "designer", "modele"],
      searchLabel: tt("Rechercher une marque"),
      options: facets.vendors.map((v) => ({ value: v, label: v })),
    },
    ...(familyList.length > 1 || filters.types.length
      ? [
          {
            label: tt("Catégorie"),
            value: several(filters.types, "catégories"),
            params: ["famille"],
            multiple: true,
            searchLabel: tt("Rechercher une catégorie"),
            options: familyList.map((f) => ({
              value: f.type,
              label: f.type,
              group: groupOf(f.type),
              hint: f.count || undefined,
              keywords: facets.keywords?.[f.type]?.join(" "),
            })),
          } satisfies Chip,
        ]
      : []),
    ...(designers.length > 1 || filters.designers.length
      ? [
          {
            label: tt("Designer"),
            value: several(filters.designers, "designers"),
            params: ["designer"],
            multiple: true,
            searchLabel: tt("Rechercher un designer"),
            options: designers.map((d) => ({ value: d.name, label: d.name, hint: d.count })),
          } satisfies Chip,
        ]
      : []),
    // En stock : vaut pour tout le catalogue, sauf les pièces détachées (Cyril, 11/12/2026).
    ...(!pieces
      ? [{ label: tt("En stock"), value: stocked ? tt("En stock") : null, params: ["stock"], toggle: true } satisfies Chip]
      : []),
  ];

  // Défilement continu : la page suivante se charge en approchant du bas.
  const search = useLocation().search;
  const more = useFetcher<typeof loader>();
  const [extra, setExtra] = useState<{ items: typeof items; next: string | null }>({
    items: [],
    next: null,
  });
  useEffect(() => setExtra({ items: [], next: null }), [search]);
  useEffect(() => {
    const d = more.data;
    if (!d || more.state !== "idle") return;
    setExtra((e) => {
      const known = new Set([...items, ...e.items].map((i) => i.id));
      return {
        items: [...e.items, ...d.items.filter((i) => !known.has(i.id))],
        next: d.next,
      };
    });
  }, [more.data, more.state]);
  const cursor = extra.items.length ? extra.next : next;
  const loadMore = () => {
    if (cursor && more.state === "idle")
      more.load(`/app/catalogue${query(cursor)}`);
  };
  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !cursor) return;
    const io = new IntersectionObserver(
      (entries) => entries.some((e) => e.isIntersecting) && loadMore(),
      { rootMargin: "1200px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  });
  // Rangées complètes : tant qu'il reste des produits, la dernière rangée
  // incomplète attend la page suivante.
  const grid = useRef<HTMLUListElement>(null);
  const [cols, setCols] = useState(1);
  useEffect(() => {
    const el = grid.current;
    if (!el) return;
    const measure = () =>
      setCols(
        getComputedStyle(el).gridTemplateColumns.split(" ").filter(Boolean).length || 1,
      );
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [items.length > 0]);
  const shown = useMemo(() => {
    const all = [...items, ...extra.items];
    if (!cursor || all.length < cols) return all;
    return all.slice(0, all.length - (all.length % cols));
  }, [items, extra.items, cursor, cols]);
  const anyLead = shown.some((p) => p.leadTime);
  return (
    <main id="contenu" className="workspace catalogue">
      <header className="catalogue-head">
        <h1>{pieces ? tt("Pièces détachées") : univers ? UNIVERSE_LABELS[univers] : tt("Catalogue")}</h1>
        <PriceViewMenu />
      </header>
      {/* Rayons : tout, le mobilier, les luminaires, les objets (Cyril, 11/12/2026)
          et les pièces détachées, à part (Cyril, 10/12/2026). Ils vivent ici, pas
          dans le menu, pour garder le menu léger. */}
      <NavTabs
        className="catalogue-shelves"
        label={tt("Rayons du catalogue")}
        navRef={shelvesRef}
        items={[
          { to: "/app/catalogue", label: tt("Tout"), active: !pieces && !univers },
          ...UNIVERSES.map((u) => ({
            to: `/app/catalogue?univers=${u}`,
            label: UNIVERSE_LABELS[u],
            active: univers === u,
          })),
          { to: "/app/catalogue?rayon=pieces", label: tt("Pièces détachées"), active: pieces },
        ]}
      />
      {/* Recherche et pastilles sur une rangée, comme Devis. */}
      <div className="catalogue-toolbar">
      <Form method="get" className="catalogue-filters">
        {pieces && <input type="hidden" name="rayon" value="pieces" />}
        {univers && <input type="hidden" name="univers" value={univers} />}
        <SearchField
          name="q"
          wrapperClassName="max-w-none"
          aria-label={pieces ? tt("Rechercher une pièce détachée") : tt("Rechercher")}
          placeholder={pieces ? tt("Pièce, produit concerné, référence…") : tt("Produit, designer, type, référence…")}
          defaultValue={filters.q}
          onChange={(e) => apply(e.currentTarget.form!, 400)}
        />
        {/* Filtres posés, gardés quand la recherche change. */}
        {filters.vendors.map((v) => <input key={v} type="hidden" name="marque" value={v} />)}
        {filters.types.map((v) => <input key={v} type="hidden" name="famille" value={v} />)}
        {filters.designers.map((v) => <input key={v} type="hidden" name="designer" value={v} />)}
        {filters.model && <input type="hidden" name="modele" value={filters.model} />}
        {stocked && <input type="hidden" name="stock" value="1" />}
      </Form>
      {/* Filtres en pastilles, comme Devis (relecture du 15/12/2026, défaut 34) :
          « + Marque », « + Catégorie », « + Designer », « En stock ». */}
      <FilterChips chips={chips} />
      </div>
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
          <Link to={otherShelf}>{pieces ? tt("Voir dans le catalogue") : tt("Voir les pièces détachées")}</Link>
        </p>
      )}
      {stocked && !error && (
        <p className="catalogue-stock-note">
          {tt("En stock au magasin d’Uccle. Quantité confirmée au devis.")}
        </p>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {items.length ? (
        <ul
          className={`catalogue-grid${openQuote ? " can-drag" : ""}`}
          aria-busy={busy}
          ref={grid}
        >
          {shown.map((p, rank) => (
            <li
              key={p.id}
              className={`catalogue-item${dragCard?.id === p.id ? " is-dragging" : ""}`}
              onDragStart={(e) => {
                if (!openQuote || p.group) return;
                e.dataTransfer.effectAllowed = "copy";
                dragRef.current = p;
                setDragCard(p);
              }}
              onDragEnd={() => {
                dragRef.current = null;
                setDragCard(null);
                setDropKey("");
              }}
            >
              {openQuote && !p.group && (
                <button
                  type="button"
                  // Le « + » devient une coche le temps du bandeau « Ajouté »
                  // (mouvement.css) : les deux signes sont là, l'un remplace l'autre.
                  className={`catalogue-add${addedHere === p.numericId ? " is-ajoute" : ""}`}
                  aria-label={tt("Ajouter {title} au devis {title_}", { title: p.title, title_: openQuote.title })}
                  title={lastRoom ? tt("Ajouter dans {lastRoom}", { lastRoom }) : tt("Ajouter au devis")}
                  disabled={adder.state !== "idle"}
                  onClick={() => void quickAdd(p)}
                >
                  <span aria-hidden="true" className="catalogue-add-signe">
                    +
                  </span>
                  <svg aria-hidden="true" className="catalogue-add-coche" viewBox="0 0 20 20">
                    <path d="M5.5 10.5l3 3 6-7" />
                  </svg>
                </button>
              )}
              <Link
                to={
                  p.group
                    ? link({ model: p.group.model })
                    : `/app/catalogue/${p.numericId}${p.variants > 1 && !p.variantTitle ? "" : `?variante=${p.variantNumericId}`}`
                }
                className={p.group ? "catalogue-card is-group" : "catalogue-card"}
                draggable={p.group ? false : undefined}
                // La photo de la carte devient celle de la fiche (mouvement.css).
                viewTransition={!p.group}
                onClick={p.group ? undefined : nommerPhoto}
              >
                <div className="catalogue-photo">
                  {p.group && (
                    <span className="catalogue-versions">{tx("{count} versions", { count: p.group.count })}</span>
                  )}
                  {p.image ? (
                    <img
                      ref={marquerChargee}
                      src={sized(p.image, 600)}
                      srcSet={widths(p.image, [300, 450, 600])}
                      sizes="(max-width: 820px) 46vw, 300px"
                      alt={p.imageAlt}
                      // Les premières cartes sont à l'écran dès l'arrivée :
                      // leurs photos partent tout de suite.
                      loading={rank < 8 ? "eager" : "lazy"}
                    />
                  ) : (
                    <span className="catalogue-nophoto">
                      {p.vendor}
                      <small>{tt("Photo à venir")}</small>
                    </span>
                  )}
                </div>
                <div className="catalogue-meta">
                  <small>{p.vendor}</small>
                  <strong title={p.title}>{tidy(p.title)}</strong>
                  {/* Pied collé en bas : prix et délai sur la même ligne d'une
                      carte à l'autre, quel que soit le titre (défaut 34). La
                      ligne du délai est gardée dès qu'une carte en a un. */}
                  <span className="catalogue-foot">
                  <span className="catalogue-row">
                    <span
                      className="catalogue-finish"
                      title={p.group ? p.group.versions.join(", ") : undefined}
                    >
                      {p.group
                        ? p.group.versions.join(", ")
                        : p.variants > 1 && !p.variantTitle
                          ? tt("{variants} finitions", { variants: p.variants })
                          : p.variantTitle}
                    </span>
                    <span className="catalogue-price">
                      <CataloguePrice cents={p.minPrice} from={p.maxPrice > p.minPrice} className="inline" />
                    </span>
                  </span>
                  {stocked ? (
                    <small className="catalogue-lead catalogue-instock">{tt("En stock")}</small>
                  ) : p.leadTime ? (
                    <small className="catalogue-lead">{p.leadTime}</small>
                  ) : (
                    anyLead && <small className="catalogue-lead" aria-hidden="true">&nbsp;</small>
                  )}
                  </span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        !error && (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <SearchXIcon />
              </EmptyMedia>
              <EmptyTitle>{tt("Aucun produit trouvé")}</EmptyTitle>
              <EmptyDescription>{tt("Retirez un filtre ou changez de mot")}</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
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
              <Button variant="outline" asChild>
              <Link to={home} reloadDocument>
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
              </Button>
            )}
            </EmptyContent>
          </Empty>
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
              {...dropZone(`s:${section.id}`, `section:${section.id}`, `dans ${section.title}`)}
            >
              <h3>{section.title}</h3>
              <p className="drop-hint">{tt("Nouveau produit dans cette pièce")}</p>
              {section.groups.map((g) => (
                <div
                  key={g.id}
                  className={`drop-group${dropKey === `g:${g.id}` ? " over" : ""}`}
                  {...dropZone(`g:${g.id}`, `alternative:${g.id}`, `en alternative à ${g.name}`)}
                >
                  {g.image ? <img src={sized(g.image, 96)} alt="" /> : <span className="thumb" />}
                  <span>
                    {g.name}
                    <small>{tt("En alternative")}</small>
                  </span>
                </div>
              ))}
            </section>
          ))}
          {openQuote.sections.length === 0 && (
            <section
              className={dropKey === "end" ? "over" : ""}
              {...dropZone("end", "end", "au devis")}
            >
              <h3>{tt("Devis vide")}</h3>
              <p className="drop-hint">{tt("Déposer ici pour commencer")}</p>
            </section>
          )}
          <section
            className={`drop-option${dropKey === "option" ? " over" : ""}`}
            {...dropZone("option", "option", "en option")}
          >
            <h3>{tt("En option")}</h3>
            <p className="drop-hint">{tt("Hors total")}</p>
          </section>
        </aside>
      )}
      {(openQuote || quotes.length > 0) && (
        <div
          ref={dockRef}
          className={`catalogue-dock${dragCard ? " dragging" : ""}${folded ? " is-folded" : ""}`}
          role="region"
          aria-label={tt("Devis en cours")}
        >
          <Button
            type="button"
            variant="ghost"
            size={folded ? "sm" : "icon-sm"}
            className="dock-fold"
            aria-expanded={!folded}
            aria-label={folded ? undefined : tt("Replier la barre du devis")}
            title={folded ? undefined : tt("Replier la barre du devis")}
            onClick={() => fold(!folded)}
          >
            {folded ? <ChevronUpIcon aria-hidden="true" /> : <ChevronDownIcon aria-hidden="true" />}
            {folded && tt("Devis en cours")}
          </Button>
          {/* Un seul sélecteur de devis, la pièce juste à côté (Cyril, 04/12/2026).
              Les noms se lisent en entier, sur plusieurs lignes au besoin
              (relecture 5, défaut 1 ; Cyril, 10/12/2026). Popover et Command
              de l'outil, navigables aux flèches, avec recherche pour le devis ;
              menu radio pour la pièce (relecture 7, défaut 2). */}
          <Popover open={pickQuote} onOpenChange={setPickQuote}>
            <div className="dock-pick dock-pick-quote">
              <PopoverTrigger asChild>
                <button type="button" className="dock-pick-trigger" title={tt("Changer de devis")}>
                  <small>{tt("Devis")}</small>
                  <strong>{openQuote ? openQuote.title : tt("Choisir…")}</strong>
                  <ChevronsUpDownIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                </button>
              </PopoverTrigger>
            </div>
            <PopoverContent
              side="top"
              align="start"
              className="w-[min(380px,calc(100vw-2rem))] p-0"
              onOpenAutoFocus={(e) => {
                // Sans champ de recherche, le focus va à la liste : les
                // flèches choisissent un devis.
                const root = (e.currentTarget as HTMLElement).querySelector<HTMLElement>("[cmdk-root]");
                if (root && !root.querySelector("input")) {
                  e.preventDefault();
                  root.focus();
                }
              }}
            >
              <Command tabIndex={-1} className="outline-none">
                {quotes.length > 6 && (
                  <CommandInput
                    className="min-h-0 border-0 bg-transparent px-0 shadow-none"
                    placeholder={tt("Chercher un devis")}
                    aria-label={tt("Chercher un devis")}
                  />
                )}
                <CommandList className="max-h-[min(60vh,420px)]">
                  <CommandEmpty>{tt("Aucun devis")}</CommandEmpty>
                  <CommandGroup heading={tt("Devis en cours")} className="[&_[cmdk-group-heading]]:font-normal">
                    {(openQuote ? [quotes.find((x) => x.id === openQuote.id) ?? null, ...otherQuotes] : otherQuotes).map((q) => {
                      const current = !q || q.id === openQuote?.id;
                      const title = q ? q.title : openQuote!.title;
                      return (
                        <CommandItem
                          key={q ? q.id : "courant"}
                          value={`${q ? q.id : openQuote!.id} ${title} ${q?.customer ?? ""} ${q?.number ?? ""}`}
                          onSelect={() => {
                            setPickQuote(false);
                            if (!current) chooseQuote(q!.id);
                          }}
                          // Même marqueur que les menus radio (Pièce, Prix affichés) :
                          // un point à gauche (relecture 8, défaut 5).
                          className="items-start pl-8"
                          aria-current={current ? "true" : undefined}
                        >
                          <span className="pointer-events-none absolute left-2 flex size-3.5 items-center justify-center">
                            {current && <CircleIcon aria-hidden="true" className="size-2 fill-current text-foreground" />}
                          </span>
                          <span className="grid min-w-0 flex-1 gap-0.5 [overflow-wrap:anywhere]">
                            <span className={current ? "font-medium" : undefined}>{title}</span>
                            {/* Le numéro distingue deux devis du même nom. */}
                            <span className="text-xs text-muted-foreground">
                              {[q?.customer, q?.number].filter(Boolean).join(" · ")}
                              {current && openQuote && (
                                <>
                                  {q?.customer || q?.number ? " · " : ""}
                                  <span className="whitespace-nowrap tabular-nums">{money(openQuote.total)} HTVA</span>
                                </>
                              )}
                            </span>
                          </span>
                        </CommandItem>
                      );
                    })}
                  </CommandGroup>
                  {openQuote && (
                    <>
                      <CommandSeparator />
                      <CommandGroup>
                        <CommandItem
                          value="ne-plus-ajouter"
                          onSelect={() => {
                            setPickQuote(false);
                            chooseQuote(null);
                          }}
                        >
                          {tt("Ne plus ajouter à ce devis")}
                        </CommandItem>
                      </CommandGroup>
                    </>
                  )}
                </CommandList>
              </Command>
            </PopoverContent>
          </Popover>
          {openQuote && room && openQuote.sections.length > 0 && (
            <DropdownMenu modal={false}>
              <div className="dock-pick dock-pick-room">
                <DropdownMenuTrigger asChild>
                  <button type="button" className="dock-pick-trigger" title={tt("Changer de pièce")}>
                    <small>{tt("Pièce")}</small>
                    <strong>{room.title}</strong>
                    <ChevronsUpDownIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                  </button>
                </DropdownMenuTrigger>
              </div>
              <DropdownMenuContent
                side="top"
                align="start"
                className="w-[min(320px,calc(100vw-2rem))]"
              >
                <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">{tt("Pièce")}</DropdownMenuLabel>
                <DropdownMenuRadioGroup value={room.id} onValueChange={chooseRoom}>
                  {openQuote.sections.map((section) => (
                    <DropdownMenuRadioItem key={section.id} value={section.id} className="items-start">
                      <span className="grid min-w-0 gap-0.5 [overflow-wrap:anywhere]">
                        <span>{section.title}</span>
                        <span className="text-xs text-muted-foreground">
                          {section.groups.length
                            ? (section.groups.length > 1 ? tt("{length} produits", { length: section.groups.length }) : tt("{length} produit", { length: section.groups.length }))
                            : tt("Vide")}
                        </span>
                      </span>
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <span className="dock-status" role="status" {...addedPause}>
            {dragCard && openQuote ? (
              <span className="dock-hint">
                {tx("Déposez {gras} dans une pièce, à droite.", { gras: <b>{dragCard.title}</b> })}
              </span>
            ) : added ? (
              adder.state !== "idle" ? (
                <>{tx("Ajout de {title}…", { title: added.title })}</>
              ) : adder.data?.error ? (
                <span className="dock-error">{adder.data.error}</span>
              ) : undoer.state !== "idle" ? (
                <>{tt("Annulation…")}</>
              ) : (
                <>
                  <span
                    className="dock-added"
                    title={tt("{title} ajouté{v2}", { title: added.title, v2: added.where ? ` ${added.where}` : "" })}
                  >
                    {tx("{title} ajouté{v1}", { title: added.title, v1: added.where ? ` ${added.where}` : "" })}
                  </span>
                  <Button variant="link" type="button" onClick={undo}>
                    {tt("Annuler")}
                  </Button>
                </>
              )
            ) : chooser.data?.error ? (
              <span className="dock-error">{chooser.data.error}</span>
            ) : openQuote ? null : (
              <span className="dock-hint">
                {tt("Choisissez le devis en cours pour y ajouter des produits.")}
              </span>
            )}
          </span>
          {openQuote && (
            <span className="dock-total">
              {/* Chaque ajout fait réagir le total : on voit où le produit est allé. */}
              {/* Deux classes en alternance : le pouls se rejoue à chaque ajout
                  sans remonter le montant, dont les chiffres défilent. */}
              <strong
                className={totalBump ? (totalBump % 2 ? "is-change" : "is-change-bis") : undefined}
              >
                <ChiffresRoulants texte={money(openQuote.total)} />
              </strong>
              <small>{tt("HTVA")}</small>
            </span>
          )}
          {openQuote && (
            <Link to={`/app/quotes/${openQuote.id}`} className="button primary dock-open">
              {tx("Ouvrir{el}", { el: <span className="dock-suffix">{tt("le devis")}</span> })}
            </Link>
          )}
        </div>
      )}
      {cursor && (
        <div className="catalogue-more" ref={sentinel}>
          <Button variant="outline" type="button" onClick={loadMore} disabled={more.state !== "idle"}>
            {more.state !== "idle" ? tt("Chargement…") : tt("Afficher plus de produits")}
          </Button>
        </div>
      )}
    </main>
  );
}
