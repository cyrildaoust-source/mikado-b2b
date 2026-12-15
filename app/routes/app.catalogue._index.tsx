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
import { Picker } from "../components/catalog/Picker";
import { useAideCourte } from "../components/useAideCourte";
import { groupOf, UNIVERSE_LABELS, UNIVERSES, universeOf, universeOfCategory } from "../domain/categories";
import { chooseFinish } from "../components/catalog/FinishChooser";
import { PriceViewMenu } from "../components/PriceViewMenu";
import { CataloguePrice } from "../components/ProPrice";
import { pageTitle } from "../domain/brand";
import { readRoom, saveRoom } from "../lib/room-choice";
import { marquerChargee, nommerPhoto, useChangement } from "../lib/mouvement";
import { ChiffresRoulants } from "../components/ChiffresRoulants";
import { useT } from "../i18n/react";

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
  // Sur petit téléphone, la recherche partage sa ligne avec « En stock » :
  // le texte d'aide se raccourcit pour tenir sans être coupé (15/12/2026).
  const champ = useRef<HTMLInputElement>(null);
  const aideLongue = pieces ? tt("Pièce, produit concerné, référence…") : tt("Produit, designer, type, référence…");
  useAideCourte(
    champ,
    pieces
      ? [aideLongue, tt("Pièce, référence…"), tt("Rechercher…")]
      : [aideLongue, tt("Produit, designer…"), tt("Rechercher…")],
  );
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
    // La page reste où elle est : cocher une marque ne ramène plus en haut
    // (Cyril, 14/12/2026). Les filtres ne suivent pas la page : on ne s'en
    // sert que quand ils sont à l'écran.
    // Moins de résultats : la page garde au moins sa hauteur à l'écran, elle
    // ne remonte pas d'elle-même et le pied de page reste dessous.
    timer.current = setTimeout(() => {
      const main = form.closest("main");
      if (main) {
        const keep = Math.ceil(window.innerHeight - main.getBoundingClientRect().top);
        main.style.minHeight = `${Math.max(keep, parseFloat(main.style.minHeight) || 0)}px`;
      }
      filtering.current = true;
      submit(form, { replace: true, preventScrollReset: true });
    }, delay);
  };
  // Autre rayon, autre page de résultats, « Tout effacer » : la hauteur gardée
  // pendant les filtres n'a plus lieu d'être, la page reprend la sienne.
  const filtering = useRef(false);
  const where = useLocation();
  useEffect(() => {
    if (!filtering.current) document.querySelector<HTMLElement>("main")?.style.removeProperty("min-height");
    filtering.current = false;
  }, [where.pathname, where.search]);
  // Écran tourné ou fenêtre élargie : la hauteur gardée ne vaut plus. La
  // hauteur seule (barre d'adresse du téléphone qui se replie) ne compte pas.
  useEffect(() => {
    let width = window.innerWidth;
    const free = () => {
      if (window.innerWidth === width) return;
      width = window.innerWidth;
      document.querySelector<HTMLElement>("main")?.style.removeProperty("min-height");
    };
    window.addEventListener("resize", free);
    return () => window.removeEventListener("resize", free);
  }, []);
  // « Tout effacer » : sa place est gardée même sans filtre, cocher le premier
  // filtre ne pousse plus la liste ouverte ni les produits (Cyril, 14/12/2026).
  // Grand écran : dans l'en-tête, à gauche des prix ; téléphone : sous les
  // listes (sans-sauts.css montre l'un ou l'autre).
  const reset = (className: string) =>
    filtered ? (
      <Link to={home} reloadDocument className={className}>
        {tt("Tout effacer")}
      </Link>
    ) : (
      <button type="button" className={`${className} is-empty`} disabled>
        {tt("Tout effacer")}
      </button>
    );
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
  // Rayon et filtres affichés : la grille est recréée quand ils changent
  // (voir sa clé), pas quand la page suivante s'ajoute.
  const shelf = query();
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
  }, [items.length > 0, shelf]);
  const shown = useMemo(() => {
    const all = [...items, ...extra.items];
    if (!cursor || all.length < cols) return all;
    return all.slice(0, all.length - (all.length % cols));
  }, [items, extra.items, cursor, cols]);
  return (
    <main className="workspace catalogue">
      <header className="catalogue-head">
        <h1>{pieces ? tt("Pièces détachées") : univers ? UNIVERSE_LABELS[univers] : tt("Catalogue")}</h1>
        <PriceViewMenu />
        {reset("catalogue-reset catalogue-head-reset")}
      </header>
      {/* Rayons : tout, le mobilier, les luminaires, les objets (Cyril, 11/12/2026)
          et les pièces détachées, à part (Cyril, 10/12/2026). Ils vivent ici, pas
          dans le menu, pour garder le menu léger. */}
      <nav className="catalogue-shelves" aria-label={tt("Rayons du catalogue")}>
        <Link
          to="/app/catalogue"
          aria-current={pieces || univers ? undefined : "page"}
          prefetch="intent"
        >
          {tt("Tout")}
        </Link>
        {UNIVERSES.map((u) => (
          <Link
            key={u}
            to={`/app/catalogue?univers=${u}`}
            aria-current={univers === u ? "page" : undefined}
            prefetch="intent"
          >
            {UNIVERSE_LABELS[u]}
          </Link>
        ))}
        <Link
          to="/app/catalogue?rayon=pieces"
          aria-current={pieces ? "page" : undefined}
          prefetch="intent"
        >
          {tt("Pièces détachées")}
        </Link>
      </nav>
      {demo && <p className="demo-ribbon">{tt("Démonstration · catalogue fictif")}</p>}
      {/* Entrée (« Rechercher » au clavier du téléphone) passe par apply :
          la page ne remonte pas en haut et garde sa hauteur. */}
      <Form
        method="get"
        className="catalogue-filters"
        onSubmit={(e) => {
          e.preventDefault();
          apply(e.currentTarget);
        }}
      >
        {pieces && <input type="hidden" name="rayon" value="pieces" />}
        {univers && <input type="hidden" name="univers" value={univers} />}
        <input
          name="q"
          type="search"
          aria-label={pieces ? tt("Rechercher une pièce détachée") : tt("Rechercher")}
          placeholder={aideLongue}
          ref={champ}
          defaultValue={filters.q}
          onChange={(e) => apply(e.currentTarget.form!, 400)}
        />
        <Picker
          name="marque"
          all="Toutes les marques"
          plural="marques"
          options={facets.vendors.map((v) => ({ value: v, count: 0 }))}
          selected={filters.vendors}
          onChange={(form) => {
            // Catégories et designers dépendent des marques : on repart de tous.
            form
              .querySelectorAll<HTMLInputElement>(
                'input[name="famille"], input[name="designer"]',
              )
              .forEach((c) => (c.checked = false));
            form
              .querySelectorAll<HTMLInputElement>('input[name="modele"]')
              .forEach((c) => (c.disabled = true));
            apply(form);
          }}
        />
        {/* La liste des catégories est toujours là, grisée tant qu'elle n'a
            rien à proposer : changer de rayon ou de marque ne fait plus
            apparaître ni disparaître une ligne de filtres (15/12/2026). */}
        <Picker
          name="famille"
          all="Toutes les catégories"
          plural="catégories"
          options={familyList.map((f) => ({
            value: f.type,
            count: f.count,
            group: groupOf(f.type),
            keywords: facets.keywords?.[f.type],
          }))}
          selected={filters.types}
          onChange={(form) => apply(form)}
          disabled={!(familyList.length > 1 || (filters.vendors.length > 0 && familyList.length > 0) || filters.types.length > 0)}
          hint={tt("Pas de catégorie à choisir")}
        />
        {/* Les designers dépendent de la marque. Sans choix possible, la
            liste reste à sa place, grisée, dans tous les rayons : elle
            n'apparaît plus d'un coup en faisant passer les filtres sur deux
            lignes (15/12/2026). */}
        <Picker
          className="picker-designer"
          name="designer"
          all="Tous les designers"
          plural="designers"
          options={designers.map((d) => ({ value: d.name, count: d.count }))}
          selected={filters.designers}
          onChange={(form) => apply(form)}
          disabled={designers.length < 2 && filters.designers.length === 0}
          hint={
            filters.vendors.length
              ? tt("Pas de designer à choisir pour cette marque")
              : tt("Choisissez d'abord une marque")
          }
        />
        {filters.model && <input type="hidden" name="modele" value={filters.model} />}
        {/* En stock : une case qui vaut pour tout le catalogue, le mobilier et
            les objets (Cyril, 11/12/2026). */}
        {!pieces && (
          <label className="catalogue-instock-toggle">
            <input
              type="checkbox"
              name="stock"
              value="1"
              defaultChecked={stocked}
              onChange={(e) => apply(e.currentTarget.form!)}
            />
            {tt("En stock")}
          </label>
        )}
        {reset("catalogue-reset")}
      </Form>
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
      {/* La ligne « En stock » a sa place gardée (invisible sans la case
          cochée), rayon des pièces compris : cocher « En stock » ou changer
          de rayon ne pousse plus les produits. Sur
          téléphone, une version courte tient sur une ligne (15/12/2026). */}
      {!error && (
        <p
          className={stocked && !pieces ? "catalogue-stock-note" : "catalogue-stock-note is-empty"}
          aria-hidden={stocked && !pieces ? undefined : true}
        >
          <span className="stock-note-long">{tt("En stock au magasin d’Uccle. Quantité confirmée au devis.")}</span>
          <span className="stock-note-short">{tt("Stock d’Uccle, quantité confirmée au devis.")}</span>
        </p>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {items.length ? (
        <ul
          // Un autre rayon ou d'autres filtres : une autre grille. Sans cette
          // clé, une carte déjà présente plus bas (une suspension dans « Tout »)
          // remontait à sa nouvelle place et les cartes se redistribuaient en
          // glissant ; le navigateur comptait un saut (15/12/2026).
          key={shelf}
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
                      <CataloguePrice cents={p.minPrice} from={p.maxPrice > p.minPrice} />
                    </span>
                  </span>
                  {stocked ? (
                    <small className="catalogue-lead catalogue-instock">{tt("En stock")}</small>
                  ) : (
                    p.leadTime && <small className="catalogue-lead">{p.leadTime}</small>
                  )}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        !error && (
          <div className="empty-state">
            <h2>{tt("Aucun produit trouvé")}</h2>
            <p>{tt("Retirez un filtre ou changez de mot.")}</p>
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
              <Link to={home} reloadDocument className="button">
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
          className={`catalogue-dock${dragCard ? " dragging" : ""}`}
          role="region"
          aria-label={tt("Devis en cours")}
        >
          {/* Un seul sélecteur de devis, la pièce juste à côté (Cyril, 04/12/2026). */}
          <details className="action-menu dock-menu dock-pick dock-pick-quote">
            <summary title={tt("Changer de devis")}>
              <small>{tt("Devis")}</small>
              {/* Barre compacte : un nom long finit en « … », le nom entier est dans
                  l'infobulle et dans le menu (contrôle visuel, coupe admise). */}
              <strong title={openQuote?.title} data-coupe-admise="barre du catalogue">{openQuote ? openQuote.title : tt("Choisir…")}</strong>
            </summary>
            <div>
              {openQuote && (
                <button type="button" className="active" aria-pressed="true" onClick={(e) => {
                  e.currentTarget.closest("details")!.open = false;
                }}>
                  <span>
                    {openQuote.title}
                    <small>
                      {[
                        ...(() => {
                          const q = quotes.find((x) => x.id === openQuote.id);
                          return q ? [q.customer, q.number] : [];
                        })(),
                        `${money(openQuote.total)} HTVA`,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </small>
                  </span>
                </button>
              )}
              {otherQuotes.map((q) => (
                <button
                  key={q.id}
                  type="button"
                  onClick={(e) => {
                    e.currentTarget.closest("details")!.open = false;
                    chooseQuote(q.id);
                  }}
                >
                  <span>
                    {q.title}
                    {/* Le numéro distingue deux devis du même nom. */}
                    <small>{[q.customer, q.number].filter(Boolean).join(" · ")}</small>
                  </span>
                </button>
              ))}
              {openQuote && (
                <button
                  type="button"
                  className="dock-pick-leave"
                  onClick={(e) => {
                    e.currentTarget.closest("details")!.open = false;
                    chooseQuote(null);
                  }}
                >
                  {tt("Ne plus ajouter à ce devis")}
                </button>
              )}
            </div>
          </details>
          {openQuote && room && openQuote.sections.length > 0 && (
            <details className="action-menu dock-menu dock-pick dock-pick-room">
              <summary title={tt("Changer de pièce")}>
                <small>{tt("Pièce")}</small>
                <strong title={room.title} data-coupe-admise="barre du catalogue">{room.title}</strong>
              </summary>
              <div>
                {openQuote.sections.map((section) => (
                  <button
                    key={section.id}
                    type="button"
                    aria-pressed={section.id === room.id}
                    className={section.id === room.id ? "active" : ""}
                    onClick={(e) => {
                      e.currentTarget.closest("details")!.open = false;
                      chooseRoom(section.id);
                    }}
                  >
                    <span>
                      {section.title}
                      <small>
                        {section.groups.length
                          ? (section.groups.length > 1 ? tt("{length} produits", { length: section.groups.length }) : tt("{length} produit", { length: section.groups.length }))
                          : tt("Vide")}
                      </small>
                    </span>
                  </button>
                ))}
              </div>
            </details>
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
                  <button type="button" className="text-button" onClick={undo}>
                    {tt("Annuler")}
                  </button>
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
          <button type="button" onClick={loadMore} disabled={more.state !== "idle"}>
            {more.state !== "idle" ? tt("Chargement…") : tt("Afficher plus de produits")}
          </button>
        </div>
      )}
    </main>
  );
}
