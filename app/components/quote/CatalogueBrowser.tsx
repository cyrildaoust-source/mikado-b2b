import { categoryOf, type categoryOptions, OTHER_CATEGORY } from "../../domain/categories";
import { tidy } from "../../domain/typography";
import { dashed } from "../../domain/format";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import { PriceViewMenu } from "../PriceViewMenu";
import { CataloguePrice } from "../ProPrice";
import { useFetcher } from "react-router";
import { sized } from "../catalog/image";
import { Picker } from "../catalog/Picker";
import { MoreProducts } from "../catalog/MoreProducts";
import { ProductInfo } from "./ProductInfo";
import { marquerChargee } from "../../lib/mouvement";
import { useT } from "../../i18n/react";
import { catalogPageSearch, catalogSearch, parseCatalogQuery, type CatalogQuery } from "../../domain/catalog-query";
import { useAideCourte } from "../useAideCourte";
import { LIBELLES } from "../../i18n/libelles";
import { jeton } from "../../design/jetons";

const useClientLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

export type CatalogueCard = {
  id: string;
  numericId: string;
  title: string;
  variants?: number;
  group?: string;
  mode?: CatalogueTarget["mode"];
  section?: string;
};

export type CatalogueTarget = {
  group: string;
  name: string;
  mode: "alternative" | "option" | "room" | "lot";
  section?: string;
  family?: string;
  taken: string[];
  product?: { numericId: string; title: string; variants: number };
  refine?: boolean;
  quiet?: boolean;
  rooms?: { id: string; title: string }[];
};

/** Carte en cours de glisser : lue par les zones de dépôt de l'éditeur.
 * Une simple référence suffit, le geste ne dure que le temps du glisser. */
export const catalogueDrag: MutableRefObject<CatalogueCard | null> = {
  current: null,
};

export const CATALOGUE_ADD = "mikado:catalogue-add";

type Page = {
  filters: CatalogQuery;
  corrected: string | null;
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
  facets: { vendors: string[] };
  families: ReturnType<typeof categoryOptions>;
  error: string | null;
};

export function CatalogueBrowser({
  quoteId,
  open,
  onClose,
  alternative,
  onCancelAlternative,
  onTarget,
  rooms: savedRooms = [],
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
  const champ = useRef<HTMLInputElement>(null);
  useAideCourte(champ, [tt("Produit, designer, référence…"), tt("Produit, designer…"), tt("Rechercher…")]);
  const first = useFetcher<Page>();
  const more = useFetcher<Page>();
  const [query, setQuery] = useState(() => new URLSearchParams());
  const [redraw, setRedraw] = useState(0);
  const [pages, setPages] = useState<(Pick<Page, "items" | "next"> & { scope: string }) | null>(null);
  const [dragId, setDragId] = useState("");
  const [preview, setPreview] = useState<{
    card: Page["items"][number];
    add: (() => void) | null;
  } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const pane = useRef<HTMLElement>(null);
  const familyName = categoryOf(alternative?.family || "");
  const family = familyName === OTHER_CATEGORY ? "" : familyName;
  const taken = new Set(alternative?.taken || []);
  const roomList = alternative?.rooms?.length ? alternative.rooms : savedRooms;
  const room = alternative?.mode === "room" ? alternative : null;
  const lot = alternative?.mode === "lot" ? alternative : null;
  const pair =
    alternative && alternative.mode !== "room" && !lot ? alternative : null;
  const sentinel = useRef<HTMLDivElement>(null);
  const aimed = useRef("");
  useEffect(() => {
    if (pair?.mode !== "alternative" || !family) return;
    const key = `${pair.group}:${family}`;
    if (aimed.current === key) return;
    aimed.current = key;
    if (query.getAll("famille").length) return;
    const p = new URLSearchParams(query);
    p.set("famille", family);
    setQuery(p);
    setRedraw((n) => n + 1);
  }, [pair?.mode, pair?.group, family]);

  const url = (q: URLSearchParams) => {
    const p = new URLSearchParams(q);
    p.set("index", "");
    return `/app/catalogue?${p}`;
  };
  const data = first.data;
  const grille = data && catalogSearch(data.filters).toString();
  // Tant que la première page reste affichée, garder ses rangées et son
  // bouton de pagination. La prochaine réponse les remplace en un seul rendu.
  const scope = useMemo(
    () => JSON.stringify([grille, data?.corrected, data?.next, data?.items.map((i) => i.id)]),
    [data, grille],
  );
  const extra = pages?.scope === scope ? pages : null;
  const nextPage = extra ? extra.next : data?.next;
  const current = grille === catalogSearch(parseCatalogQuery(query)).toString();
  const cursor = current && first.state === "idle" ? nextPage : null;
  const requested = useRef<string>();
  const [pageError, setPageError] = useState<string | null>(null);
  const reading = useRef<{ card: Element; offset: number; scrollTop: number }>();
  useEffect(() => {
    requested.current = undefined;
    setPageError(null);
    first.load(url(query));
  }, [query]);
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
    if (!data || !d || more.state !== "idle" || !cursor || requested.current !== cursor) return;
    if (catalogSearch(d.filters).toString() !== catalogPageSearch(data.filters, data.corrected, cursor).toString()) return;
    if (d.error) return setPageError(d.error);
    setPages((p) => {
      const previous = p?.scope === scope ? p.items : [];
      const known = new Set([...(data?.items || []), ...previous].map((i) => i.id));
      return {
        scope,
        items: [...previous, ...d.items.filter((i) => !known.has(i.id))],
        next: d.next,
      };
    });
  }, [more.data, more.state]);

  const items = [...(data?.items || []), ...(extra?.items ?? [])];
  const loadMore = (manual = false) => {
    if (!data || !cursor || more.state !== "idle" || (!manual && requested.current === cursor)) return;
    setPageError(null);
    requested.current = cursor;
    // Afficher l’état de chargement avant qu’une réponse très rapide
    // puisse le remplacer. Sinon le volet peut garder la page précédente.
    more.load(url(catalogPageSearch(data.filters, data.corrected, cursor)), { flushSync: true });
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
  }, [open, grille, data?.corrected, query, cursor, more.state, pageError]);

  const apply = (form: HTMLFormElement, delay = 0) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const p = new URLSearchParams();
      const f = new FormData(form);
      const q = String(f.get("q") || "").trim();
      if (q) p.set("q", q);
      f.getAll("marque").forEach((v) => p.append("marque", String(v)));
      f.getAll("famille").forEach((v) => p.append("famille", String(v)));
      setQuery(p);
    }, delay);
  };
  const clear = () => {
    clearTimeout(timer.current);
    // Les deux listes sont recréées ci-dessous. Vider aussi la recherche
    // par son champ pour que React détecte le collage du même texte.
    if (champ.current) champ.current.value = "";
    setQuery(new URLSearchParams());
    setRedraw((n) => n + 1);
  };
  const vendors = query.getAll("marque");
  const types = query.getAll("famille");
  const families = data?.families ?? [];
  const filtered = !!(query.get("q") || vendors.length || types.length);
  const busy = first.state !== "idle";

  const roomBanner =
    alternative?.mode === "room" ||
    (!alternative && Boolean(onTarget) && savedRooms.length > 1);
  return (
    <>
    {open && <div className="pane-scrim" aria-hidden="true" onClick={onClose} />}
    <aside
      ref={pane}
      className={`catalogue-pane${open ? " open" : ""}`}
      aria-label={tt("Catalogue")}
    >
      <header className="pane-head">
        <h2>{tt("Catalogue")}</h2>
        <small>{tt("Glissez ou utilisez +")}</small>
        <PriceViewMenu className="pane-price-view" inQuote />
        <button
          type="button"
          className="text-button pane-close"
          onClick={onClose}
        >
          {tt(LIBELLES.fermer)}
        </button>
      </header>
      {roomBanner && (
        <div className="alternative-banner room-banner" role="status">
          <p>
            {onTarget && roomList.length > 1 ? (
              <label className="room-switch">
                {tt("Ajouter dans")}
                <select
                  value={alternative?.section || roomList.at(-1)!.id}
                  onChange={(e) => {
                    const r = roomList.find((x) => x.id === e.target.value);
                    if (r)
                      onTarget({
                        group: "",
                        mode: "room",
                        taken: [],
                        rooms: roomList,
                        section: r.id,
                        name: r.title,
                        quiet: true,
                      });
                  }}
                >
                  {roomList.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.title || tt("Produits")}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <>
                {tx("Ajouter dans {gras}", { gras: <strong>{alternative?.name}</strong> })}
              </>
            )}
          </p>
          {alternative && (
            <button type="button" className="text-button" onClick={onCancelAlternative}>
              {tt("Terminé")}
            </button>
          )}
        </div>
      )}
      {lot && (
        <div className="alternative-banner room-banner" role="status">
          <p>
            {tx("Lot {gras}{el}", { gras: <strong>{lot.name}</strong>, el: <small>{tt("Ajoutez les produits du lot avec +.")}</small> })}
          </p>
          <button type="button" className="text-button" onClick={onCancelAlternative}>
            {tt("Terminé")}
          </button>
        </div>
      )}
      {pair && (
        <div className="alternative-banner room-banner pair-banner" role="status">
          <p>
            <span className="pair-head">
              {pair.mode === "option" ? tt("Option pour") : tt("Alternative à")}
              <button type="button" className="text-button" onClick={onCancelAlternative}>
                {tt("Annuler")}
              </button>
            </span>
            <strong className="pair-target" title={pair.name}>
              {pair.name}
            </strong>
            <small className="pair-links">
              {pair.product && pair.product.variants > 1 && (
                <button
                  type="button"
                  className="text-button"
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
                          mode: pair.mode,
                        },
                      }),
                    );
                    onCancelAlternative?.();
                  }}
                >
                  {tt("Autre finition")}
                </button>
              )}
              {family &&
                (types.length === 1 && types[0] === family ? (
                  <button
                    type="button"
                    className="text-button"
                    onClick={clear}
                  >
                    {tt("Tout le catalogue")}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="text-button"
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
                  </button>
                ))}
              {!(pair.product && pair.product.variants > 1) && !family &&
                (pair.mode === "option"
                  ? tt("Ajoutez avec + ; hors total si non coché.")
                  : tt("+ ou glisser sur la ligne"))}
            </small>
          </p>
        </div>
      )}
      <form
        className="catalogue-filters"
        onSubmit={(e) => {
          e.preventDefault();
          apply(e.currentTarget);
        }}
      >
        <label className="catalogue-search">
          <span>{tt("Rechercher un produit")}</span>
          <input
            name="q"
            type="search"
            placeholder={tt("Produit, designer, référence…")}
            ref={champ}
            onChange={(e) => apply(e.currentTarget.form!, 250)}
          />
        </label>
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
          onChange={(form) => {
            form
              .querySelectorAll<HTMLInputElement>('input[name="famille"]')
              .forEach((c) => (c.checked = false));
            apply(form);
          }}
        />
        <Picker
          key={`f-${vendors.join("|")}-${redraw}`}
          name="famille"
          all="Catégories"
          plural="catégories"
          options={families}
          selected={types}
          onChange={(form) => apply(form)}
          disabled={!types.length && families.length < (vendors.length ? 1 : 2)}
          hint={tt("Pas de catégorie à choisir")}
        />
        <button
          type="button"
          className={filtered ? "text-button pane-reset" : "text-button pane-reset is-empty"}
          onClick={clear}
          disabled={!filtered}
        >
          {tt("Tout effacer")}
        </button>
      </form>
      <div className="pane-scroll">
        {data?.corrected && (
          <p className="muted" role="status">
            {tx("Rien pour « {q} ». Résultats pour {gras}.", { q: data.filters.q, gras: <b>{data.corrected}</b> })}
          </p>
        )}
        {data?.error && (
          <p role="alert" className="error">
            {tt(data.error)}
          </p>
        )}
        {items.length > 0 && (
          <ul
            key={grille}
            className="catalogue-grid squelette-suite"
            aria-busy={busy}
          >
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
                      group: (pair || lot)?.group,
                      mode: (pair || lot)?.mode,
                      section: room ? room.section || "" : undefined,
                    },
                  }),
                );
                if (pair) onCancelAlternative?.();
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
                    catalogueDrag.current = p;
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
                          : room
                          ? tt("Ajouter {title} dans {name}", { title: p.title, name: room.name })
                          : alternative?.mode === "option"
                          ? tt("Ajouter {title} en option de {name}", { title: p.title, name: alternative.name })
                          : alternative
                            ? tt("Proposer {title} en alternative à {name}", { title: p.title, name: alternative.name })
                            : tt("Ajouter {title} au devis", { title: p.title })
                      }
                      title={
                        lot
                          ? tt("Ajouter au lot")
                          : room
                          ? tt("Ajouter dans la pièce")
                          : alternative?.mode === "option"
                          ? tt("Ajouter en option")
                          : alternative
                            ? tt("Proposer en alternative")
                            : tt("Ajouter à la dernière pièce")
                      }
                      onClick={() => add(p)}
                    >
                      <span aria-hidden="true">+</span>
                      {pair && (
                        <span className="add-label">
                          {pair.mode === "option"
                            ? tt("Option")
                            : tt("Alternative")}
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
                          {p.vendor}
                          <small>{tt("Photo à venir")}</small>
                        </span>
                      )}
                    </div>
                    <div className="catalogue-meta">
                      <small>{p.vendor}</small>
                      <button
                        type="button"
                        className="catalogue-sheet"
                        draggable={false}
                        onClick={() => setPreview({ card: p, add: already ? null : () => add(p) })}
                      >
                        <strong>{tidy(p.title)}</strong>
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
                          />
                        </span>
                      </span>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {busy && !items.length && <SqueletteCartes />}
        {!busy && data && !items.length && !data.error && (
          <div className="empty-state" role="status">
            <h3>{tt("Aucun produit trouvé")}</h3>
            <p>
              {filtered
                ? tt("Retirez un filtre ou changez de mot.")
                : tt("Catalogue vide.")}
            </p>
            {filtered && (
              <button type="button" onClick={clear}>
                {tt("Tout effacer")}
              </button>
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
              <button
                type="button"
                className="primary product-summary-add"
                onClick={() => {
                  preview.add?.();
                  setPreview(null);
                }}
              >
                {tt("Ajouter au devis")}
              </button>
            )
          }
        />
      )}
    </>
  );
}

function SqueletteCartes({ n = 6, label = "Recherche…" }: { n?: number; label?: string }) {
  return (
    <>
      <p className="visually-hidden" role="status">
        {label}
      </p>
      <ul className="catalogue-grid squelette-cartes" aria-hidden="true">
        {Array.from({ length: n }, (_, i) => (
          <li key={i} className="catalogue-item">
            <div className="catalogue-card">
              <div className="catalogue-photo squelette-photo" />
              <div className="catalogue-meta">
                <span className="squelette-ligne squelette-court" />
                <span className="squelette-ligne" />
                <span className="squelette-ligne squelette-moyen" />
              </div>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
