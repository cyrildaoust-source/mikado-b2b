import { CATALOGUE_ADD, catalogueDrag, type CatalogueCard, type CatalogueTarget } from "./catalogue-drag";
import { categoryOf, groupOf, OTHER_CATEGORY } from "../../domain/categories";
import { tidy } from "../../domain/typography";
import { dashed } from "../../domain/format";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useDragPreview } from "./useDragPreview";
import { X } from "lucide-react";
import { PriceViewMenu } from "../PriceViewMenu";
import { CataloguePrice, usePriceView } from "../ProPrice";
import { useFetcher } from "react-router";
import { sized } from "../catalog/image";
import { BrandLink } from "../catalog/BrandLink";
import { CatalogueGrid, CatalogueTitle, CatalogueSkeleton } from "../catalog/CatalogueGrid";
import { Picker } from "../catalog/Picker";
import { MoreProducts } from "../catalog/MoreProducts";
import { ProductInfo } from "./QuoteDialogs";
import { marquerChargee } from "../../lib/mouvement";
import { useT } from "../../i18n/react";
import { catalogSearch, mergeCatalogPage, parseCatalogQuery, type CatalogQuery } from "../../domain/catalog-query";
import { useAideCourte } from "../useAideCourte";
import { LIBELLES } from "../../i18n/libelles";
import { jeton } from "../../design/jetons";
import { ChoiceSelect } from "../ChoiceSelect";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";

const useClientLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

const paneAction = "min-h-7 px-0 py-1 text-xs pointer-coarse:min-h-touch text-left";

type Page = {
  filters: CatalogQuery;
  restart: boolean;
  items: (CatalogueCard & {
    vendor: string;
    variantTitle: string;
    variantNumericId: string;
    minPrice: number;
    maxPrice: number;
    variants: number;
    leadTime?: string | null;
    image: string | null;
    imageAlt: string;
  })[];
  next: string | null;
  facets: { vendors: string[]; types: string[]; keywords?: Record<string, string[]> };
  families: { type: string; count: number }[];
  error: string | null;
};

export function CatalogueBrowser({
  quoteId,
  open,
  onClose,
  alternative,
  onCancelAlternative,
  onTarget,
  rooms: roomList = [],
}: {
  quoteId: number;
  onTarget?: (t: CatalogueTarget) => void;
  rooms?: { id: string; title: string }[];
  open: boolean;
  onClose: () => void;
  alternative?: CatalogueTarget | null;
  onCancelAlternative?: () => void;
}) {
  const { t: tt, tx } = useT();
  const priceView = usePriceView();
  const searchId = useId();
  const champ = useRef<HTMLInputElement>(null);
  useAideCourte(champ, [tt("Produit, designer, référence…"), tt("Produit, designer…"), tt("Rechercher…")]);
  const first = useFetcher<Page>();
  const more = useFetcher<Page>();
  const [query, setQuery] = useState(() => new URLSearchParams());
  const [redraw, setRedraw] = useState(0);
  const [pages, setPages] = useState<(Pick<Page, "items" | "next"> & { scope: string }) | null>(null);
  const [dragId, setDragId] = useState("");
  const showDragPreview = useDragPreview();
  const [preview, setPreview] = useState<{
    card: Page["items"][number];
    add: (() => void) | null;
  } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const pane = useRef<HTMLElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const returnScroll = useRef<number | null>(null);
  useClientLayoutEffect(() => {
    const panel = pane.current;
    const editor = panel?.closest(".quote-workspace")?.querySelector<HTMLElement>(".quote-pane");
    if (!panel || !editor) return;
    const overlay = matchMedia(`(max-width: ${jeton("--rupture-1000")})`);
    if (!open) {
      // React rétablit le focus précédent après le nettoyage des effets.
      // Attendre que le volet soit fermé pour le rendre au déclencheur.
      if (returnScroll.current !== null) {
        window.scrollTo({ top: returnScroll.current, behavior: "instant" });
        returnScroll.current = null;
      }
      const back = returnFocus.current;
      returnFocus.current = null;
      if (back && (overlay.matches || panel.contains(document.activeElement))) {
        const target = back.isConnected ? back : editor.querySelector<HTMLElement>(".catalogue-toggle");
        target?.focus({ preventScroll: true });
      }
      return;
    }
    const active = document.activeElement;
    const menuButton = active?.closest('[role="menu"]')?.getAttribute("aria-labelledby");
    const trigger = menuButton ? document.getElementById(menuButton) : active;
    // Au premier montage, StrictMode peut rejouer l’effet avec le focus
    // déjà dans le tiroir. Garder le déclencheur jusqu’à la fermeture.
    returnFocus.current ??= trigger instanceof HTMLElement && editor.contains(trigger)
      ? trigger
      : editor.querySelector<HTMLElement>(".alternative-group.is-target .row-menu button")
        ?? editor.querySelector<HTMLElement>(".catalogue-toggle");
    const sync = () => {
      // En tiroir le devis passe en position fixe. Sauver sa position avant
      // le verrouillage, puis la rendre à la page ou au volet côte à côte.
      if (overlay.matches) returnScroll.current ??= window.scrollY;
      editor.inert = overlay.matches;
      if (!overlay.matches && returnScroll.current !== null) {
        editor.scrollTop = returnScroll.current;
        returnScroll.current = null;
      }
      if (overlay.matches && !panel.contains(document.activeElement)) {
        const target = matchMedia("(pointer: fine)").matches ? champ.current : panel.querySelector<HTMLElement>(".pane-close");
        target?.focus({ preventScroll: true });
      }
    };
    const cycle = (event: KeyboardEvent) => {
      if (!overlay.matches || event.key !== "Tab" || event.defaultPrevented ||
          document.querySelector('[data-slot=select-content][data-state=open], dialog[open], [role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]')) return;
      const controls = [...panel.querySelectorAll<HTMLElement>("button, input, select, textarea, a[href], summary, [tabindex]")]
        .filter((el) => el.tabIndex >= 0 && !el.matches(":disabled") && !el.closest("[inert]") && el.getClientRects().length);
      const start = event.shiftKey ? controls.at(-1) : controls[0];
      const end = event.shiftKey ? controls[0] : controls.at(-1);
      if (start && (document.activeElement === end || !panel.contains(document.activeElement))) {
        event.preventDefault();
        start.focus();
      }
    };
    sync();
    overlay.addEventListener("change", sync);
    document.addEventListener("keydown", cycle);
    return () => {
      overlay.removeEventListener("change", sync);
      document.removeEventListener("keydown", cycle);
      editor.inert = false;
    };
  }, [open]);
  const familyName = categoryOf(alternative?.family || "");
  const family = familyName === OTHER_CATEGORY ? "" : familyName;
  const taken = new Set(alternative?.taken || []);
  const room = alternative?.mode === "room" && alternative.section ? alternative : null;
  const lot = alternative?.mode === "lot" ? alternative : null;
  const pair =
    alternative && alternative.mode !== "room" && !lot ? alternative : null;
  const sentinel = useRef<HTMLDivElement>(null);
  const url = (q: URLSearchParams, after?: string) => {
    const p = new URLSearchParams(q);
    p.set("index", "");
    p.set("panneau", "devis");
    if (after) p.set("apres", after);
    return `/app/catalogue?${p}`;
  };
  const data = first.data;
  const grille = data && catalogSearch(data.filters).toString();
  // Tant que la première page reste affichée, garder ses rangées et son
  // bouton de pagination. La prochaine réponse les remplace en un seul rendu.
  const scope = useMemo(
    () => JSON.stringify([grille, data?.next, data?.items.map((i) => i.id)]),
    [data, grille],
  );
  const extra = pages?.scope === scope ? pages : null;
  const nextPage = extra ? extra.next : data?.next;
  const current = grille === catalogSearch(parseCatalogQuery(query)).toString();
  const cursor = current && first.state === "idle" ? nextPage : null;
  const requested = useRef<string>();
  const [pageError, setPageError] = useState<string | null>(null);
  const reading = useRef<{ card: Element; offset: number; scrollTop: number }>();
  // Le volet reste monté après la première ouverture. Ne demander les
  // résultats d’une nouvelle recherche que lorsqu’il est visible.
  const [offline, setOffline] = useState(false);
  const loaded = useRef<URLSearchParams>();
  const aimed = useRef("");
  const autoFamily = useRef("");
  const resolvingFamily = pair?.resolvingFamily && !query.size;
  const aim = pair?.mode === "alternative" && family ? `${pair.group}:${family}` : "";
  useEffect(() => {
    // Ouvrir directement la famille de l’alternative, sans aller chercher
    // entre-temps une page de résultats qui serait aussitôt remplacée.
    if (resolvingFamily) return;
    if (aim && aimed.current !== aim) {
      const selected = query.getAll("famille");
      if (!selected.length || (selected.length === 1 && selected[0] === autoFamily.current && selected[0] !== family)) {
        const p = new URLSearchParams(query);
        p.set("famille", family);
        autoFamily.current = family;
        setQuery(p);
        setRedraw((n) => n + 1);

        return;
      }
    }

    // React peut rejouer l'effet avant que setQuery ne soit appliqué.
    // Ne valider la cible qu'une fois son filtre présent dans la requête.
    aimed.current = aim;
    if (loaded.current === query || !open) return;
    const load = () => {
      // Ne pas demander le module de la route si la première ouverture
      // se fait sans réseau. Le reprendre dès que le volet peut se remplir.
      if (!navigator.onLine) {
        setOffline(true);
        window.addEventListener("online", load, { once: true });
        return;
      }

      setOffline(false);
      loaded.current = query;
      requested.current = undefined;
      setPageError(null);
      first.load(url(query));
    };

    load();

    return () => {
      window.removeEventListener("online", load);
    };
  }, [query, open, aim, family, resolvingFamily]);
  useEffect(() => {
    requested.current = undefined;
    setPageError(null);
    setPages(null);
  }, [scope]);
  // Pendant la recherche, on peut encore descendre dans les anciens
  // résultats. Sur écran bas, c’est le volet entier qui défile. À la
  // réponse, remonter jusqu'à la première carte sans déplacer les filtres
  // s'ils sont encore visibles, ni toucher au défilement du devis.
  useClientLayoutEffect(() => {
    reading.current = undefined;
    const panel = pane.current;
    const list = panel?.querySelector<HTMLElement>(".pane-scroll");
    if (!panel || !list) return;
    list.scrollTop = 0;
    if (!panel.scrollTop) return;
    const offset = list.getBoundingClientRect().top - panel.getBoundingClientRect().top;
    if (offset < 0) panel.scrollTop += offset;
  }, [grille]);
  useEffect(() => {
    const d = more.data;
    if (!d || more.state !== "idle" || !cursor || d.filters.after !== cursor || requested.current !== cursor) return;
    if (catalogSearch({ ...d.filters, after: undefined }).toString() !== grille) return;
    if (d.error) return setPageError(d.error);
    setPages((p) => {
      const previous = p?.scope === scope ? p.items : data?.items ?? [];
      return {
        scope,
        items: mergeCatalogPage(previous, d),
        next: d.next,
      };
    });
  }, [more.data, more.state]);

  const items = extra?.items ?? data?.items ?? [];
  const loadMore = (manual = false) => {
    if (!cursor || more.state !== "idle" || (!manual && requested.current === cursor)) return;
    // Maj+Tab peut faire défiler le volet jusqu'au bouton de pagination.
    // Avant sa désactivation puis son retrait, garder le focus sur la
    // dernière fiche lue. Tab rejoindra le premier produit ajouté.
    if (sentinel.current?.contains(document.activeElement))
      pane.current?.querySelector<HTMLElement>(".catalogue-item:last-child .catalogue-sheet")
        ?.focus({ preventScroll: true });
    setPageError(null);
    requested.current = cursor;
    // Afficher l’état de chargement avant qu’une réponse très rapide
    // puisse le remplacer. Sinon le volet peut garder la page précédente.
    more.load(url(query, cursor), { flushSync: true });
  };
  useEffect(() => {
    const panel = pane.current;
    const list = panel?.querySelector<HTMLElement>(".pane-scroll");
    if (!panel || !list) return;
    const el = sentinel.current;
    let io: IntersectionObserver | undefined;
    // Sur un écran bas, le volet entier défile. En tournant le téléphone,
    // conserver le produit lu, même si le nombre de colonnes change.
    const compact = window.matchMedia(
      `(max-height: ${jeton("--rupture-640")}), ` +
      `(min-width: ${jeton("--rupture-1001")}) and (max-width: ${jeton("--rupture-1180")}) and (max-height: ${jeton("--rupture-720")})`,
    );
    let root = compact.matches ? panel : list;
    let width = list.clientWidth;
    const remember = (event?: Event) => {
      if (width !== list.clientWidth || compact.matches !== (root === panel)) return;
      // Un défilement direct jusqu’au bas du volet peut devancer la
      // notification de l’observateur. loadMore dédoublonne par page.
      if (event && el && !pageError && root.scrollTop > 0 && root.scrollTop + root.clientHeight >= root.scrollHeight - 1)
        loadMore();
      // Le défilement de restauration ne change pas le produit lu. Si
      // trois colonnes en remplacent deux, une autre carte peut passer
      // en tête de la rangée et décaler la lecture à chaque aller-retour.
      if (reading.current?.card.isConnected && reading.current.scrollTop === root.scrollTop) return;
      reading.current = undefined;
      if (!root.scrollTop) return;
      const cards = list.getElementsByClassName("catalogue-item");
      const top = root.getBoundingClientRect().top;
      // Chercher la première rangée visible sans relire toute la liste.
      let lo = 0, hi = cards.length;
      while (lo < hi) {
        const mid = Math.floor((lo + hi) / 2);
        if (cards[mid].getBoundingClientRect().bottom <= top) lo = mid + 1;
        else hi = mid;
      }
      const card = cards[lo];
      if (!card) return;
      const rect = card.getBoundingClientRect();
      if (rect.height && rect.top < top + root.clientHeight)
        reading.current = { card, offset: (rect.top - top) / rect.height, scrollTop: root.scrollTop };
    };
    const observe = () => {
      if (!el || !cursor || pageError) return;
      io = new IntersectionObserver(
        (entries) => entries.some((e) => e.isIntersecting) && loadMore(),
        { root, rootMargin: `${jeton("--taille-600")} 0px` },
      );
      io.observe(el);
    };
    const rotate = () => {
      // Sur tablette, la grille peut changer de colonnes tout en gardant
      // la même zone de défilement. Le clavier seul ne change pas sa largeur.
      const next = compact.matches ? panel : list;
      if (next === root && width === list.clientWidth) return;
      width = list.clientWidth;
      const anchor = reading.current;
      if (next === root && !anchor?.card.isConnected) return;
      io?.disconnect();
      root.removeEventListener("scroll", remember);
      root.scrollTop = 0;
      root = next;
      if (anchor?.card.isConnected) {
        const rect = anchor.card.getBoundingClientRect();
        root.scrollTop += rect.top - root.getBoundingClientRect().top - rect.height * anchor.offset;
        anchor.scrollTop = root.scrollTop;
        // En paysage, WebKit ramène le champ actif dans le volet après
        // la rotation. Le quitter seulement si la carte l’a mis hors écran.
        const field = champ.current;
        if (root === panel && field && field === document.activeElement &&
            field.getBoundingClientRect().bottom <= panel.getBoundingClientRect().top)
          field.blur();
      } else root.scrollTop = 0;
      root.addEventListener("scroll", remember, { passive: true });
      observe();
    };
    remember();
    observe();
    root.addEventListener("scroll", remember, { passive: true });
    compact.addEventListener("change", rotate);
    const size = new ResizeObserver(rotate);
    size.observe(list);
    return () => {
      root.removeEventListener("scroll", remember);
      compact.removeEventListener("change", rotate);
      size.disconnect();
      io?.disconnect();
    };
  }, [open, grille, query, cursor, more.state, pageError]);

  useEffect(() => () => clearTimeout(timer.current), []);
  const vendors = query.getAll("marque");
  const types = query.getAll("famille");
  const apply = (brands = vendors, categories = types, delay = 0) => {
    clearTimeout(timer.current);
    const search = () => {
      const p = new URLSearchParams();
      const q = champ.current?.value.trim();
      if (q) p.set("q", q);
      brands.forEach((v) => p.append("marque", v));
      categories.forEach((v) => p.append("famille", v));
      setQuery(p);
    };
    if (delay) timer.current = setTimeout(search, delay);
    else search();
  };
  const clear = () => {
    clearTimeout(timer.current);
    autoFamily.current = "";
    // Les deux listes sont recréées ci-dessous. Vider aussi la recherche
    // par son champ pour que React détecte le collage du même texte.
    if (champ.current) champ.current.value = "";
    setQuery(new URLSearchParams());
    setRedraw((n) => n + 1);
  };
  const families = data?.families.length
    ? data.families
    : (data?.facets.types || []).map((type) => ({ type, count: 0 }));
  const filtered = !!(query.get("q") || vendors.length || types.length);
  const busy = first.state !== "idle" || !!resolvingFamily;

  const roomBanner = onTarget && roomList.length > 0 && (!alternative || alternative.mode === "room");
  const destination = roomList.find((r) => r.id === room?.section);
  return (
    <>
    {open && <div className="pane-scrim" aria-hidden="true" onClick={onClose} />}
    <aside
      ref={pane}
      className={`catalogue-pane${open ? " open" : ""}`}
      aria-label={tt("Catalogue")}
    >
      <header className="pane-head">
        <div className="pane-heading">
          <h2>{tt("Catalogue")}</h2>
          <small aria-live="polite">
            {priceView === "tvac" ? tt("Tous les prix sont TVAC") : tt("Tous les prix sont HTVA")}
          </small>
        </div>
        <PriceViewMenu className="pane-price-view" inQuote />
        <Button
          type="button"
          variant="ghost"
          className="pane-close px-2 has-[>svg]:px-2"
          aria-label={tt(LIBELLES.fermer)}
          onClick={onClose}
        >
          <X aria-hidden="true" />
          <span>{tt(LIBELLES.fermer)}</span>
        </Button>
      </header>
      {roomBanner && (
        <div className="room-destination">
          <ChoiceSelect
            inline
            label={tt("Ajouter dans")}
            value={destination?.id || ""}
            options={[{ value: "", label: tt("Choisir à l’ajout") }, ...roomList.map((r) => ({ value: r.id, label: r.title || tt("Produits") }))]}
            onChange={(id) => {
              const r = roomList.find((x) => x.id === id);
              onTarget({ group: "", mode: "room", taken: [], section: r?.id || "", name: r?.title || "", quiet: true });
            }}
          />
        </div>
      )}
      {lot && (
        <div className="alternative-banner room-banner" role="status">
          <p>
            {tx("Lot {gras}{el}", { gras: <strong>{lot.name}</strong>, el: <small>{tt("Ajoutez les produits du lot avec +.")}</small> })}
          </p>
          <Button variant="link" type="button" className={paneAction} onClick={onCancelAlternative}>
            {tt("Terminé")}
          </Button>
        </div>
      )}
      {pair && (
        <div className="alternative-banner room-banner pair-banner" role="status">
          <p>
            <span className="pair-head">
              {pair.mode === "option" ? tt("Option pour") : tt("Variante de")}
              <Button variant="link" type="button" className={paneAction} onClick={onCancelAlternative}>
                {tt("Annuler")}
              </Button>
            </span>
            <strong className="pair-target line-clamp-3" title={pair.name}>
              {pair.name}
            </strong>
            <small className="pair-links">
              <span className="basis-full">
                {pair.mode === "option"
                  ? tt("Le client peut ajouter cette option ou la laisser de côté.")
                  : tt("Le client choisit une seule variante.")}
              </span>
              {pair.mode === "alternative" && pair.product && pair.product.variants > 1 && (
                <Button variant="link" className={paneAction}
                  type="button"
                  title={tt("{v1} · {variants} finitions", { v1: tidy(pair.product.title), variants: pair.product.variants })}
                  onClick={() => {
                    const base = pair.product!;
                    window.dispatchEvent(
                      new CustomEvent<CatalogueCard>(CATALOGUE_ADD, {
                        detail: {
                          id: "",
                          numericId: base.numericId,
                          title: base.title,
                          variants: base.variants,
                          group: pair.group,
                          mode: "alternative",
                        },
                      }),
                    );
                  }}
                >
                  {tt("Autre finition")}
                </Button>
              )}
              {family &&
                (types.length === 1 && types[0] === family ? (
                  <Button variant="link" className={paneAction}
                    type="button"
                    onClick={clear}
                  >
                    {tt("Tout le catalogue")}
                  </Button>
                ) : (
                  <Button variant="link" className={paneAction}
                    type="button"
                    onClick={() => {
                      clearTimeout(timer.current);
                      const p = new URLSearchParams(query);
                      p.delete("famille");
                      p.set("famille", family);
                      setQuery(p);
                      setRedraw((n) => n + 1);
                    }}
                  >
                    {tx("Même catégorie : {family}", { family })}
                  </Button>
                ))}
            </small>
          </p>
        </div>
      )}
      <form
        className="catalogue-filters"
        onSubmit={(e) => {
          e.preventDefault();
          apply();
        }}
      >
        <div className="catalogue-search">
          <label htmlFor={searchId}>{tt("Rechercher un produit")}</label>
          <Button
            variant="link"
            type="button"
            className={`pane-reset ${paneAction}${filtered ? "" : " is-empty"}`}
            onClick={clear}
            disabled={!filtered}
          >
            {tt("Tout effacer")}
          </Button>
          <Input
            id={searchId}
            name="q"
            type="search"
            placeholder={tt("Produit, designer, référence…")}
            ref={champ}
            onChange={() => apply(vendors, types, 250)}
          />
        </div>
        <Picker
          key={`m-${redraw}`}
          name="marque"
          all="Marques"
          plural="marques"
          options={(data?.facets.vendors || []).map((v) => ({
            value: v,
            count: 0,
          }))}
          selected={vendors}
          onChange={(values) => apply(values, [])}
        />
        <Picker
          key={`f-${vendors.join("|")}-${redraw}`}
          name="famille"
          all="Catégories"
          plural="catégories"
          options={families.map((f) => ({
            value: f.type,
            count: f.count,
            group: groupOf(f.type),
            keywords: data?.facets.keywords?.[f.type],
          }))}
          selected={types}
          onChange={(values) => {
            autoFamily.current = "";
            apply(vendors, values);
          }}
          disabled={!types.length && families.length < (vendors.length ? 1 : 2)}
          hint={tt("Pas de catégorie à choisir")}
        />
      </form>
      <div className="pane-scroll">
        {offline ? (
          <p role="status">{tt("Catalogue indisponible pour le moment. Réessayez dans un instant.")}</p>
        ) : data?.error && (
          <p role="alert" className="error">
            {tt(data.error)}{" "}
            <Button variant="link" type="button" disabled={busy} onClick={() => setQuery(new URLSearchParams(query))}>
              {tt("Réessayer")}
            </Button>
          </p>
        )}
        {items.length > 0 && (
          <CatalogueGrid key={grille} className="squelette-suite" aria-busy={busy}>
            {items.map((p) => {
              const already =
                !!pair &&
                p.variants <= 1 &&
                (taken.has(p.id) ||
                  taken.has(dashed(`${p.title} - ${p.variantTitle}`)));
              const add = (card: typeof p) => {
                window.dispatchEvent(
                  new CustomEvent<CatalogueCard>(CATALOGUE_ADD, {
                    detail: {
                      id: card.id,
                      numericId: card.numericId,
                      title: card.title,
                      variants: card.variants,
                      variantTitle: card.variantTitle,
                      group: (pair || lot)?.group,
                      mode: (pair || lot)?.mode,
                      section: pair || lot ? undefined : room?.section,
                    },
                  }),
                );
              };
              return (
                <li
                  key={p.id}
                  className={`catalogue-item${dragId === p.id ? " is-dragging" : ""}${
                    already ? " is-taken" : ""
                  }`}
                  draggable={!already}
                  onDragStart={(e) => {
                    e.dataTransfer.effectAllowed = "copy";
                    e.dataTransfer.setData("text/plain", p.title);
                    catalogueDrag.current = pair ? { ...p, group: pair.group, mode: pair.mode } : p;
                    showDragPreview(e, e.currentTarget, p.title);
                    setDragId(p.id);
                    document.documentElement.classList.add("is-dragging-card");
                  }}
                  onDragEnd={() => {
                    catalogueDrag.current = null;
                    setDragId("");
                    document.documentElement.classList.remove(
                      "is-dragging-card",
                    );
                  }}
                >
                  {already ? (
                    <span className="catalogue-taken">{tt("Déjà proposé")}</span>
                  ) : (
                    <button
                      type="button"
                      className={`catalogue-add${pair ? " as-alternative" : ""}`}
                      aria-label={
                        lot
                          ? tt("Ajouter {title} au lot {name}", { title: p.title, name: lot.name })
                          : room?.name
                          ? tt("Ajouter {title} dans {name}", { title: p.title, name: room.name })
                          : alternative?.mode === "option"
                          ? tt("Ajouter {title} en option de {name}", { title: p.title, name: alternative.name })
                          : pair
                            ? tt("Proposer {title} en variante de {name}", { title: p.title, name: pair.name })
                            : tt("Ajouter {title} au devis", { title: p.title })
                      }
                      title={
                        lot
                          ? tt("Ajouter au lot")
                          : room
                          ? tt("Ajouter dans la pièce")
                          : alternative?.mode === "option"
                          ? tt("Ajouter en option")
                          : pair
                            ? tt("Proposer en variante")
                            : tt("Ajouter au devis")
                      }
                      onClick={() => add(p)}
                    >
                      <span aria-hidden="true">+</span>
                      {pair && (
                        <span className="add-label">
                          {pair.mode === "option"
                            ? tt("Option")
                            : tt("Variante")}
                        </span>
                      )}
                    </button>
                  )}
                  <div className="catalogue-card">
                    <div
                      className="catalogue-photo"
                      onClick={() => setPreview({ card: p, add: already ? null : () => add(p) })}
                    >
                      {p.image ? (
                        <img
                          ref={marquerChargee}
                          src={sized(p.image, 400)}
                          alt={p.imageAlt}
                          loading="lazy"
                          draggable={false}
                        />
                      ) : (
                        <span className="catalogue-nophoto">
                          <small>{tt("Photo à venir")}</small>
                        </span>
                      )}
                    </div>
                    <div className="catalogue-meta">
                      <small><BrandLink vendor={p.vendor} quoteId={quoteId} /></small>
                      <button
                        type="button"
                        className="catalogue-sheet"
                        draggable={false}
                        onClick={() => setPreview({ card: p, add: already ? null : () => add(p) })}
                      >
                        <CatalogueTitle title={p.title} />
                      </button>
                      <span className="catalogue-row">
                        <span className="catalogue-finish">
                          {p.variants > 1 && !p.variantTitle
                            ? tt("{variants} finitions", { variants: p.variants })
                            : p.variantTitle}
                        </span>
                        <span className="catalogue-price">
                          <CataloguePrice
                            cents={p.minPrice}
                            from={p.maxPrice > p.minPrice}
                            reserveViews
                          />
                        </span>
                      </span>
                    </div>
                  </div>
                </li>
              );
            })}
          </CatalogueGrid>
        )}
        {busy && !items.length && <CatalogueSkeleton />}
        {!busy && data && !items.length && !data.error && (
          <div className="empty-state" role="status">
            <h3>{tt("Aucun produit trouvé")}</h3>
            <p>
              {filtered
                ? tt("Retirez un filtre ou changez de mot.")
                : tt("Catalogue vide.")}
            </p>
            {filtered && (
              <Button variant="secondary" type="button" onClick={clear}>
                {tt("Tout effacer")}
              </Button>
            )}
          </div>
        )}
        {nextPage && (
          <div key={nextPage} className="catalogue-more" ref={sentinel}>
            <MoreProducts loading={more.state !== "idle"} disabled={!cursor} error={pageError} load={() => loadMore(true)} />
          </div>
        )}
      </div>
    </aside>
      {preview && (
        <ProductInfo
          quoteId={quoteId}
          line={{
            variantId: preview.card.id,
            sku: "",
            image: preview.card.image || "",
            name: preview.card.title,
            detail: "",
          }}
          admin={false}
          onClose={() => setPreview(null)}
          lead={preview.card.leadTime}
          price={
            <CataloguePrice
              cents={preview.card.minPrice}
              from={preview.card.maxPrice > preview.card.minPrice}
              className="inline"
            />
          }
          action={
            preview.add && (
              <Button
                type="button"
                className="product-summary-add"
                onClick={() => {
                  preview.add?.();
                  setPreview(null);
                }}
              >
                {pair ? (pair.mode === "option" ? tt("Ajouter en option") : tt("Proposer en variante"))
                  : lot ? tt("Ajouter au lot") : tt("Ajouter au devis")}
              </Button>
            )
          }
        />
      )}
    </>
  );
}
