import { categoryOf, groupOf, OTHER_CATEGORY } from "../../domain/categories";
import { tidy } from "../../domain/typography";
import { dashed } from "../../domain/format";
import { useEffect, useRef, useState } from "react";
import { PriceViewMenu } from "../PriceViewMenu";
import { CataloguePrice } from "../ProPrice";
import { useFetcher } from "react-router";
import { sized } from "../catalog/image";
import { Picker } from "../catalog/Picker";
import { ProductInfo } from "./ProductInfo";
import { marquerChargee } from "../../lib/mouvement";
import { useT } from "../../i18n/react";
import { useAideCourte } from "../useAideCourte";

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
  facets: { vendors: string[]; types: string[]; keywords?: Record<string, string[]> };
  families: { type: string; count: number }[];
  error: string | null;
};

/** Le catalogue à gauche du devis. Il vit hors de l'éditeur, qui se
 * recharge à chaque enregistrement : la recherche et le défilement
 * restent en place. */
// Un numéro par réponse reçue (le même objet garde le même numéro).
const numeros = new WeakMap<object, number>();
let dernierNumero = 0;
function numeroDe(reponse: object | undefined): number {
  if (!reponse) return 0;
  let n = numeros.get(reponse);
  if (n === undefined) {
    n = ++dernierNumero;
    numeros.set(reponse, n);
  }
  return n;
}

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
  const { t: tt, tx } = useT();
  // Recherche du volet : texte d'aide raccourci s'il ne tient pas (petit téléphone).
  const champ = useRef<HTMLInputElement>(null);
  useAideCourte(champ, [tt("Produit, designer, référence…"), tt("Produit, designer…"), tt("Rechercher…")]);
  const first = useFetcher<Page>();
  const more = useFetcher<Page>();
  const [query, setQuery] = useState(() => new URLSearchParams());
  // Filtres changés hors des listes (effacement, catégorie imposée) : les
  // listes sont recréées pour montrer les nouvelles cases. Une case cochée
  // dans une liste ne la recrée pas : elle reste ouverte (15/12/2026).
  const [redraw, setRedraw] = useState(0);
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
  // Le bouton propose la catégorie du produit (« Chaises » pour une chaise
  // de bar), comme le menu des catégories.
  // « Autres » ne dit rien : pas de bouton pour une fiche au type vague.
  const familyName = categoryOf(alternative?.family || "");
  const family = familyName === OTHER_CATEGORY ? "" : familyName;
  const taken = new Set(alternative?.taken || []);
  const roomList = alternative?.rooms?.length ? alternative.rooms : savedRooms;
  // Pièce visée, ou produit dont on choisit une alternative ou une option.
  const room = alternative?.mode === "room" ? alternative : null;
  // Lot : on y ajoute plusieurs produits, la cible reste ouverte comme une pièce.
  const lot = alternative?.mode === "lot" ? alternative : null;
  const pair =
    alternative && alternative.mode !== "room" && !lot ? alternative : null;
  const sentinel = useRef<HTMLDivElement>(null);
  // Test complet du 14/12/2026 : une alternative s'ouvre sur la catégorie du
  // produit (une chaise parmi les chaises), une fois par produit visé ; le
  // bouton « Tout le catalogue » du bandeau la retire. Une option garde les
  // filtres (Cyril, 08/12/2026).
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
  // Numéro de la grille : il change avec chaque première page de résultats
  // (nouveaux filtres), pas quand la suite s'ajoute en bas.
  const grille = numeroDe(data);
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
    setRedraw((n) => n + 1);
  };
  const vendors = query.getAll("marque");
  const types = query.getAll("famille");
  const families = data?.families.length
    ? data.families
    : (data?.facets.types || []).map((type) => ({ type, count: 0 }));
  const filtered = !!(query.get("q") || vendors.length || types.length);
  const busy = first.state !== "idle";

  return (
    <>
    {/* Volet ouvert sur tablette et téléphone : un voile sur le devis, qui
        referme le volet d'un toucher (comme le tiroir « Menu »). */}
    {open && <div className="pane-scrim" aria-hidden="true" onClick={onClose} />}
    <aside
      ref={pane}
      className={`catalogue-pane${open ? " open" : ""}`}
      aria-label={tt("Catalogue")}
    >
      <header className="pane-head">
        <h2>{tt("Catalogue")}</h2>
        <small>{tt("Glissez ou utilisez +")}</small>
        <PriceViewMenu className="pane-price-view" />
        <button
          type="button"
          className="text-button pane-close"
          onClick={onClose}
        >
          {tt("Fermer")}
        </button>
      </header>
      {(alternative?.mode === "room" || (!alternative && onTarget && savedRooms.length > 1)) && (
        <div className="alternative-banner room-banner" role="status">
          <p>
            {/* Plusieurs pièces : on change de pièce ici, sans fermer le
                catalogue ni chercher la pièce dans le devis (06/12/2026). */}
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
            <small>{tt("+ ou glisser")}</small>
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
        // Même hauteur que le bandeau « Ajouter dans » qu'il remplace : le
        // catalogue ne descend pas quand on propose une alternative (Cyril,
        // 09/12/2026). Une ligne de titre, le produit visé dans la case de la
        // pièce, puis les raccourcis sur la ligne du texte d'aide.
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
              {/* Même produit, autre finition : la Plia laquée, puis la Plia
                  en rotin (Cyril, 08/12/2026). La fenêtre des finitions grise
                  celles déjà au devis. */}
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
                    onClick={() => {
                      form.current?.reset();
                      setQuery(new URLSearchParams());
                      setRedraw((n) => n + 1);
                    }}
                  >
                    {tt("Tout le catalogue")}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => {
                      // Les autres filtres (marque, recherche) restent.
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
        ref={form}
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
            onChange={(e) => apply(e.currentTarget.form!, 350)}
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
        {/* Comme au catalogue : la liste des catégories est là dès
            l'ouverture, grisée tant qu'elle n'a rien à proposer (pendant le
            chargement, ou une seule catégorie sans marque choisie). Elle
            n'apparaît plus d'un coup en recomposant la ligne des filtres
            (15/12/2026). */}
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
          onChange={(form) => apply(form)}
          disabled={!(families.length > 1 || (vendors.length > 0 && families.length > 0) || types.length > 0)}
          hint={tt("Pas de catégorie à choisir")}
        />
        {/* Posé à droite de « Rechercher un produit » (sans-sauts.css), hors
            de la ligne des listes : il ne la resserre pas. */}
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
        {data?.error && (
          <p role="alert" className="error">
            {data.error}
          </p>
        )}
        {items.length > 0 && (
          <ul
            // D'autres résultats : une autre grille. Sans cette clé, une carte
            // déjà présente plus bas remontait à sa nouvelle place et les
            // cartes glissaient (comme au catalogue, 15/12/2026).
            key={grille}
            className="catalogue-grid squelette-suite"
            aria-busy={busy}
          >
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
        {/* Seulement une fois la recherche terminée : jamais pendant qu'elle tourne. */}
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
        {cursor && (
          <div className="catalogue-more" ref={sentinel}>
            <button
              type="button"
              onClick={loadMore}
              disabled={more.state !== "idle"}
            >
              {more.state !== "idle"
                ? tt("Chargement…")
                : tt("Afficher plus de produits")}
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

/**
 * Silhouettes pendant la première recherche (Cyril, 13/12/2026) : la forme des
 * cartes à venir, au lieu d'un volet vide avec « Recherche… ». Le texte reste
 * lu par les lecteurs d'écran ; les formes leur sont cachées.
 */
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
