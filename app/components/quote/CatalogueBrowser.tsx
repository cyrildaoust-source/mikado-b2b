import { tidy } from "../../domain/typography";
import { dashed } from "../../domain/quote";
import { useEffect, useRef, useState } from "react";
import { PriceViewMenu } from "../PriceViewMenu";
import { CataloguePrice } from "../ProPrice";
import { useFetcher } from "react-router";
import { sized } from "../catalog/image";
import { Picker } from "../catalog/Picker";
import { ProductInfo } from "./ProductInfo";
import { FavoriteButton, HeartIcon, useFavorites } from "../catalog/Favorite";

/** Une carte du catalogue, telle que l'éditeur la reçoit pour l'ajouter. */
export type CatalogueCard = {
  id: string; // variante (gid)
  numericId: string; // produit
  title: string;
  /** Nombre de finitions : au-delà d'une, on la choisit à l'ajout. */
  variants?: number;
  /** Ajout en alternative ou en option de ce produit du devis. */
  group?: string;
  mode?: CatalogueTarget["mode"];
  /** Ajout dans cette pièce du devis (« Ajouter un produit » d'une pièce). */
  section?: string;
};

/** Produit du devis pour lequel on choisit une alternative ou une option,
 *  ou pièce dans laquelle on ajoute des produits (mode « room »). */
export type CatalogueTarget = {
  group: string;
  name: string;
  /** « lot » : produits ajoutés au lot dont `group` est l'identifiant. */
  mode: "alternative" | "option" | "room" | "lot";
  /** Pièce visée en mode « room » ; vide : la dernière pièce du devis. */
  section?: string;
  /** Famille du produit d'origine : le catalogue s'ouvre filtré sur elle. */
  family?: string;
  /** Variantes déjà proposées pour ce produit (identifiant ou désignation). */
  taken: string[];
  /** Produit d'origine (alternative, option) : ses autres finitions se
   *  proposent en un geste, sans toucher aux filtres du catalogue. */
  product?: { numericId: string; title: string; variants: number };
  /** Complément (famille retrouvée) d'une cible déjà ouverte. */
  refine?: boolean;
  /** Cible posée sans ouvrir le catalogue (pièce qu'on vient de créer) :
   *  sur téléphone, le volet couvrirait « Ajouter une pièce ». */
  quiet?: boolean;
  /** Pièces du devis, pour changer de pièce sans quitter le catalogue. */
  rooms?: { id: string; title: string }[];
};

/** Carte en cours de glisser : lue par les zones de dépôt de l'éditeur.
 * Une simple référence suffit, le geste ne dure que le temps du glisser. */
export const catalogueDrag: { current: CatalogueCard | null } = {
  current: null,
};

/** Demande d'ajout d'une carte (bouton +) : l'éditeur l'ajoute à la
 * dernière pièce du devis. */
export const CATALOGUE_ADD = "mikado:catalogue-add";

type Page = {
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
  facets: { vendors: string[]; types: string[] };
  families: { type: string; count: number }[];
  error: string | null;
};

/** Le catalogue à gauche du devis. Il vit hors de l'éditeur, qui se
 * recharge à chaque enregistrement : la recherche et le défilement
 * restent en place. */
export function CatalogueBrowser({
  open,
  onClose,
  alternative,
  onCancelAlternative,
  onTarget,
  rooms: savedRooms = [],
}: {
  /** Change la cible (autre pièce choisie dans le bandeau). */
  onTarget?: (t: CatalogueTarget) => void;
  /** Pièces du devis enregistré, quand aucune cible ne les donne. */
  rooms?: { id: string; title: string }[];
  open: boolean;
  onClose: () => void;
  /** Produit du devis dont on choisit une alternative ou une option. */
  alternative?: CatalogueTarget | null;
  onCancelAlternative?: () => void;
}) {
  const first = useFetcher<Page>();
  const more = useFetcher<Page>();
  const [query, setQuery] = useState(() => new URLSearchParams());
  const [extra, setExtra] = useState<{
    items: Page["items"];
    next: string | null;
  }>({
    items: [],
    next: null,
  });
  const [dragId, setDragId] = useState("");
  // Aperçu d'un produit en fenêtre, par-dessus le devis (Cyril, 07/12/2026).
  const [preview, setPreview] = useState<{
    card: Page["items"][number];
    add: (() => void) | null;
  } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const pane = useRef<HTMLElement>(null);
  const form = useRef<HTMLFormElement>(null);
  // Alternative ou option : le catalogue garde ses filtres tels quels
  // (Cyril, 08/12/2026 : « ne change pas les filtres »). La famille du
  // produit se propose en un bouton du bandeau, sans s'appliquer seule.
  const family = alternative?.family || "";
  const taken = new Set(alternative?.taken || []);
  const roomList = alternative?.rooms?.length ? alternative.rooms : savedRooms;
  // Pièce visée, ou produit dont on choisit une alternative ou une option.
  const room = alternative?.mode === "room" ? alternative : null;
  // Lot : on y ajoute plusieurs produits, la cible reste ouverte comme une pièce.
  const lot = alternative?.mode === "lot" ? alternative : null;
  const pair =
    alternative && alternative.mode !== "room" && !lot ? alternative : null;
  const sentinel = useRef<HTMLDivElement>(null);

  const url = (q: URLSearchParams, after?: string) => {
    const p = new URLSearchParams(q);
    p.set("index", "");
    if (after) p.set("apres", after);
    return `/app/catalogue?${p}`;
  };
  useEffect(() => {
    first.load(url(query));
    setExtra({ items: [], next: null });
    pane.current?.querySelector(".pane-scroll")?.scrollTo({ top: 0 });
  }, [query]);
  useEffect(() => {
    const d = more.data;
    if (!d || more.state !== "idle") return;
    setExtra((e) => {
      const known = new Set(
        [...(first.data?.items || []), ...e.items].map((i) => i.id),
      );
      return {
        items: [...e.items, ...d.items.filter((i) => !known.has(i.id))],
        next: d.next,
      };
    });
  }, [more.data, more.state]);

  const data = first.data;
  const items = [...(data?.items || []), ...extra.items];
  const cursor = extra.items.length ? extra.next : data?.next || null;
  const loadMore = () => {
    if (cursor && more.state === "idle") more.load(url(query, cursor));
  };
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !cursor) return;
    const io = new IntersectionObserver(
      (entries) => entries.some((e) => e.isIntersecting) && loadMore(),
      {
        root: pane.current?.querySelector(".pane-scroll"),
        rootMargin: "600px 0px",
      },
    );
    io.observe(el);
    return () => io.disconnect();
  });

  const apply = (form: HTMLFormElement, delay = 0) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const p = new URLSearchParams();
      const f = new FormData(form);
      if (f.get("favoris") === "1") p.set("favoris", "1");
      if (f.get("favoris") === "1" && f.get("dossier")) p.set("dossier", String(f.get("dossier")));
      const q = String(f.get("q") || "").trim();
      if (q) p.set("q", q);
      f.getAll("marque").forEach((v) => p.append("marque", String(v)));
      f.getAll("famille").forEach((v) => p.append("famille", String(v)));
      setQuery(p);
    }, delay);
  };
  // « Tout effacer » : la saisie en attente (frappe de moins de 350 ms) est
  // abandonnée, sinon elle rappliquerait le mot ou les anciens filtres juste
  // après l'effacement. La cible (pièce, alternative, option) ne change pas.
  const clear = () => {
    clearTimeout(timer.current);
    form.current?.reset();
    setQuery(new URLSearchParams());
  };
  const vendors = query.getAll("marque");
  const types = query.getAll("famille");
  // Filtre « Favoris » (Cyril, 07/12/2026) : seulement les produits gardés.
  const favorites = useFavorites();
  const onlyFavorites = query.get("favoris") === "1";
  const toggleFavorites = () => {
    clearTimeout(timer.current);
    const p = new URLSearchParams(query);
    if (onlyFavorites) {
      p.delete("favoris");
      p.delete("dossier");
    } else p.set("favoris", "1");
    setQuery(p);
  };
  const families = data?.families.length
    ? data.families
    : (data?.facets.types || []).map((type) => ({ type, count: 0 }));
  const filtered = !!(query.get("q") || vendors.length || types.length || onlyFavorites);
  const busy = first.state !== "idle";

  return (
    <>
    {/* Volet ouvert sur tablette et téléphone : un voile sur le devis, qui
        referme le volet d'un toucher (comme le tiroir « Menu »). */}
    {open && <div className="pane-scrim" aria-hidden="true" onClick={onClose} />}
    <aside
      ref={pane}
      className={`catalogue-pane${open ? " open" : ""}`}
      aria-label="Catalogue"
    >
      <header className="pane-head">
        <h2>Catalogue</h2>
        <small>Glissez un produit dans une pièce, ou utilisez +</small>
        <PriceViewMenu className="pane-price-view" />
        <button
          type="button"
          className="text-button pane-close"
          onClick={onClose}
        >
          Fermer
        </button>
      </header>
      {(alternative?.mode === "room" || (!alternative && onTarget && savedRooms.length > 1)) && (
        <div className="alternative-banner room-banner" role="status">
          <p>
            {/* Plusieurs pièces : on change de pièce ici, sans fermer le
                catalogue ni chercher la pièce dans le devis (06/12/2026). */}
            {onTarget && roomList.length > 1 ? (
              <label className="room-switch">
                Ajouter dans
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
                      {r.title || "Produits"}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <>
                Ajouter dans <strong>{alternative?.name}</strong>
              </>
            )}
            <small>Choisissez des produits avec +, ou glissez-les dans la pièce.</small>
          </p>
          {alternative && (
            <button type="button" className="text-button" onClick={onCancelAlternative}>
              Terminé
            </button>
          )}
        </div>
      )}
      {lot && (
        <div className="alternative-banner room-banner" role="status">
          <p>
            Lot <strong>{lot.name}</strong>
            <small>Ajoutez les produits du lot avec +.</small>
          </p>
          <button type="button" className="text-button" onClick={onCancelAlternative}>
            Terminé
          </button>
        </div>
      )}
      {pair && (
        <div className="alternative-banner" role="status">
          <p>
            {pair.mode === "option" ? "Option pour" : "Alternative à"}{" "}
            <strong>{pair.name}</strong>
            <small>
              {pair.mode === "option"
                ? "Choisissez un produit avec +. Il reste hors total tant qu’il n’est pas coché."
                : "Choisissez un produit avec +, ou glissez-le sur la ligne."}
            </small>
          </p>
          <button
            type="button"
            className="text-button"
            onClick={onCancelAlternative}
          >
            Annuler
          </button>
          {/* Même produit, autre finition : la Plia laquée, puis la Plia en
              rotin (Cyril, 08/12/2026). La fenêtre des finitions grise
              celles déjà au devis. */}
          {pair.product && pair.product.variants > 1 && (
            <p className="banner-finish">
              <button
                type="button"
                className="banner-finish-button"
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
                {pair.mode === "option"
                  ? "Même produit, autre finition en option"
                  : "Même produit, autre finition"}
              </button>
              <small>{tidy(pair.product.title)} · {pair.product.variants} finitions</small>
            </p>
          )}
          {family && (
            <p className="banner-family">
              {types.length === 1 && types[0] === family ? (
                <>
                  Même famille : {family}
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => {
                      form.current?.reset();
                      setQuery(new URLSearchParams());
                    }}
                  >
                    Tout le catalogue
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="text-button"
                  onClick={() => {
                    // Les autres filtres (marque, recherche, favoris) restent.
                    clearTimeout(timer.current);
                    const p = new URLSearchParams(query);
                    p.delete("famille");
                    p.set("famille", family);
                    setQuery(p);
                  }}
                >
                  Voir la même famille : {family}
                </button>
              )}
            </p>
          )}
        </div>
      )}
      <form
        ref={form}
        className="catalogue-filters"
        onSubmit={(e) => {
          e.preventDefault();
          apply(e.currentTarget);
        }}
      >
        <label className="catalogue-search">
          <span>Rechercher un produit</span>
          <input
            name="q"
            type="search"
            placeholder="Produit, designer, référence…"
            onChange={(e) => apply(e.currentTarget.form!, 350)}
          />
        </label>
        <Picker
          key={`m-${vendors.join("|")}`}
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
        {families.length > 1 && (
          <Picker
            key={`f-${vendors.join("|")}-${types.join("|")}`}
            name="famille"
            all="Familles"
            plural="familles"
            options={families.map((f) => ({ value: f.type, count: f.count }))}
            selected={types}
            onChange={(form) => apply(form)}
          />
        )}
        {favorites.enabled && (
          <button
            type="button"
            className={`favorites-filter${onlyFavorites ? " is-on" : ""}`}
            aria-pressed={onlyFavorites}
            onClick={toggleFavorites}
          >
            <HeartIcon />
            Favoris
          </button>
        )}
        {onlyFavorites && <input type="hidden" name="favoris" value="1" />}
        {filtered && (
          <button type="button" className="text-button" onClick={clear}>
            Tout effacer
          </button>
        )}
        {/* Dossiers de favoris (08/12/2026) : un dossier à la fois, comme les
            onglets de la page « Mes favoris ». */}
        {onlyFavorites && favorites.folders.length > 0 && (
          <nav className="favorite-folder-tabs pane-folder-tabs" aria-label="Dossiers">
            {[{ id: 0, name: "Tous", items: [] as unknown[] }, ...favorites.folders].map((f) => {
              const current = (query.get("dossier") || "0") === String(f.id);
              return (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={current}
                  onClick={() => {
                    const p = new URLSearchParams(query);
                    if (f.id) p.set("dossier", String(f.id));
                    else p.delete("dossier");
                    setQuery(p);
                  }}
                >
                  {f.name}
                </button>
              );
            })}
          </nav>
        )}
      </form>
      <div className="pane-scroll">
        {data?.error && (
          <p role="alert" className="error">
            {data.error}
          </p>
        )}
        {items.length > 0 && (
          <ul className="catalogue-grid" aria-busy={busy}>
            {items.map((p) => {
              // Même variante que le produit visé : on ne la propose pas deux fois.
              // Plusieurs finitions : celles déjà proposées se grisent au choix.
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
                // Une pièce reçoit plusieurs produits : la cible reste jusqu'à « Terminé ».
                if (pair) onCancelAlternative?.();
              };
              // Alternative ou option : un bouton pleine largeur sous la photo,
              // pas une pilule posée dans son coin (Cyril, 08/12/2026). Sinon,
              // le « + » rond reste dans le coin de la photo.
              const addButton = (
                <button
                  type="button"
                  className={`catalogue-add${pair ? " as-alternative" : ""}`}
                  aria-label={
                    lot
                      ? `Ajouter ${p.title} au lot ${lot.name}`
                      : room
                      ? `Ajouter ${p.title} dans ${room.name}`
                      : alternative?.mode === "option"
                      ? `Ajouter ${p.title} en option de ${alternative.name}`
                      : alternative
                        ? `Proposer ${p.title} en alternative à ${alternative.name}`
                        : `Ajouter ${p.title} au devis`
                  }
                  title={
                    lot
                      ? "Ajouter au lot"
                      : room
                      ? "Ajouter dans la pièce"
                      : alternative?.mode === "option"
                      ? "Ajouter en option"
                      : alternative
                        ? "Proposer en alternative"
                        : "Ajouter à la dernière pièce"
                  }
                  onClick={() => add(p)}
                >
                  <span aria-hidden="true">+</span>
                  {pair && (
                    <span className="add-label">
                      {pair.mode === "option"
                        ? "Option"
                        : "Alternative"}
                    </span>
                  )}
                </button>
              );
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
                  <FavoriteButton
                product={p.numericId}
                title={p.title}
                variant={p.variants <= 1 || p.variantTitle ? p.id : undefined}
                className="catalogue-fav"
              />
                  {already ? (
                    <span className="catalogue-taken">Déjà proposé</span>
                  ) : (
                    !pair && addButton
                  )}
                  <div className="catalogue-card">
                    <div
                      className="catalogue-photo"
                      onClick={() => setPreview({ card: p, add: already ? null : () => add(p) })}
                    >
                      {p.image ? (
                        <img
                          src={sized(p.image, 400)}
                          alt={p.imageAlt}
                          loading="lazy"
                          draggable={false}
                        />
                      ) : (
                        <span className="catalogue-nophoto">
                          {p.vendor}
                          <small>Photo à venir</small>
                        </span>
                      )}
                    </div>
                    {pair && !already && addButton}
                    <div className="catalogue-meta">
                      <small>{p.vendor}</small>
                      {/* Le nom ouvre un aperçu par-dessus le devis : ni nouvel
                          onglet, ni second lien « Fiche produit » qui faisait
                          la même chose (Cyril, 07/12/2026). */}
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
                            ? `${p.variants} finitions`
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
        {busy && !items.length && (
          <p className="muted catalogue-searching" role="status">
            Recherche…
          </p>
        )}
        {/* Seulement une fois la recherche terminée : jamais pendant qu'elle tourne. */}
        {!busy && data && !items.length && !data.error && (
          <div className="empty-state" role="status">
            <h3>
              {onlyFavorites && !favorites.count()
                ? "Aucun favori pour le moment"
                : "Aucun produit trouvé"}
            </h3>
            <p>
              {onlyFavorites && !favorites.count()
                ? "Touchez le cœur d'un produit pour le retrouver ici."
                : filtered
                  ? "Retirez un filtre ou cherchez un autre mot."
                  : "Le catalogue est vide pour le moment."}
            </p>
            {filtered && (
              <button type="button" onClick={clear}>
                Tout effacer
              </button>
            )}
          </div>
        )}
        {cursor && (
          <div className="catalogue-more" ref={sentinel}>
            <button
              type="button"
              onClick={loadMore}
              disabled={more.state !== "idle"}
            >
              {more.state !== "idle"
                ? "Chargement…"
                : "Afficher plus de produits"}
            </button>
          </div>
        )}
      </div>
    </aside>
      {preview && (
        <ProductInfo
          line={{
            variantId: preview.card.id,
            sku: "",
            image: preview.card.image || "",
            name: preview.card.title,
            detail: "",
          }}
          admin={false}
          favorite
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
                Ajouter au devis
              </button>
            )
          }
        />
      )}
    </>
  );
}
