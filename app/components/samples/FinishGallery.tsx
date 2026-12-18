import { useState, useEffect, useRef, type ReactNode } from "react";
import {
  Link,
  useNavigate,
  useRevalidator,
  useSearchParams,
} from "react-router";
import { ArrowRight, Check, Plus } from "lucide-react";
import { useCatalogueLinks } from "../catalog/QuoteDestination";
import { DirectorySearch } from "../catalog/DirectorySearch";
import { sized, widths } from "../catalog/image";
import { BrandLink } from "../catalog/BrandLink";
import { SampleBasketList } from "./SampleBasket";
import { useBasketActions } from "./useSampleBasket";
import { StockBrowser } from "./StockBrowser";
import { useT } from "../../i18n/react";
import { fold } from "../../domain/search-fold";
import { catalogueTitle } from "../../domain/dimensions";
import { sampleItem, type FinishGroup } from "../../domain/sample-finishes";
import { jeton } from "../../design/jetons";
import type { loader } from "../../routes/app.echantillons";

type Page = Awaited<ReturnType<typeof loader>>;
type Basket = ReturnType<typeof useBasketActions>;

export function FinishGallery({
  page,
  current,
  history,
  tab,
}: {
  page: Page;
  current: NonNullable<Page["basket"]>;
  history: ReactNode;
  tab: string;
}) {
  const { t } = useT();
  const link = useCatalogueLinks();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState(page.query);
  const requested = useRef<string | null>(null);
  const [storeQuery, setStoreQuery] = useState("");
  const { state, revalidate } = useRevalidator();
  const basket = useBasketActions({
    current,
    loading: state !== "idle",
    refresh: revalidate,
  });
  const selected = new Set(current.items.map((v) => v.variantId));
  const store = tab === "magasin";
  const selecting =
    !store && !["demandes", "terminees", "selection"].includes(tab);
  const to = (name = "") => {
    const next = new URLSearchParams();
    if (name) next.set("onglet", name);
    if (page.query) next.set("q", page.query);
    if (page.after) next.set("apres", page.after);
    return link("/app/echantillons" + (next.size ? "?" + next : ""));
  };
  const results = (after = "") => {
    const next = new URLSearchParams(params);
    if (after) next.set("apres", after);
    else next.delete("apres");
    return "?" + next;
  };

  useEffect(() => {
    // Une réponse lente ne doit pas écraser les lettres saisies entre-temps.
    if (requested.current !== page.query) setSearch(page.query);
    requested.current = null;
  }, [page.query]);
  useEffect(() => {
    if (!selecting || search.trim() === page.query) return;
    const timer = window.setTimeout(() => {
      const next = new URLSearchParams(params);
      next.delete("apres");
      if (search.trim()) next.set("q", search.trim().slice(0, 100));
      else next.delete("q");
      requested.current = search.trim();
      setParams(next, { replace: true, preventScrollReset: true });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [search, selecting, page.query, params, setParams]);

  const terms = fold(storeQuery).split(" ").filter(Boolean);
  const rows = store
    ? page.inStore.filter((r) => {
        const hay = fold([r.vendor, r.group, r.model, r.finish].join(" "));
        return terms.every((term) => hay.includes(term));
      })
    : [];

  return (
    <main className="workspace mk-finishes">
      <header className="list-header mk-heading">
        <h1>{t("Échantillons")}</h1>
        {(selecting || store) && (
          <DirectorySearch
            value={store ? storeQuery : search}
            change={store ? setStoreQuery : setSearch}
            label={t("Marque, produit ou finition")}
          />
        )}
      </header>
      <div className="mk-switch">
        <nav aria-label={t("Échantillons")}>
          <Link to={to()} aria-current={selecting ? "page" : undefined}>
            {t("Finitions")}
          </Link>
          <Link
            to={to("demandes")}
            aria-current={
              tab === "demandes" || tab === "terminees" ? "page" : undefined
            }
          >
            {t("Mes demandes")}
          </Link>
          <Link to={to("magasin")} aria-current={store ? "page" : undefined}>
            {t("Au magasin")}
          </Link>
        </nav>
        {(selected.size > 0 || tab === "selection") && (
          <Link
            className="mk-action mk-primary"
            to={to("selection")}
            aria-current={tab === "selection" ? "page" : undefined}
          >
            {t("Ma sélection")} ({selected.size}){" "}
            {tab !== "selection" && <ArrowRight size={17} />}
          </Link>
        )}
      </div>
      {tab === "selection" ? (
        <section className="selection-page mk-review">
          <Link to={to()} className="button">
            {t("Choisir des finitions")}
          </Link>
          <p className="mk-hint">
            {t(
              "Ces finitions restent dans votre panier jusqu’à l’envoi de la demande. Votre devis reste inchangé.",
            )}
          </p>
          <SampleBasketList
            key={current.userId}
            basket={basket}
            onSent={() => navigate(to("demandes"), { replace: true })}
          />
        </section>
      ) : store ? (
        <section className="mk-store">
          <h2>{t("Magasin d’Uccle")}</h2>
          {rows.length ? (
            <StockBrowser rows={rows} />
          ) : page.inStore.length ? (
            <p>{t("Aucun résultat.")}</p>
          ) : (
            <p>
              {t("Pour vérifier la disponibilité d’un échantillon, écrivez à")}{" "}
              <a href="mailto:shop@mikadodeco.be">shop@mikadodeco.be</a>.
            </p>
          )}
        </section>
      ) : selecting ? (
        <>
          <div className="mk-guide">
            <p className="mk-hint">
              {t(
                "Sélectionnez les finitions à tester. Votre devis reste inchangé.",
              )}
            </p>
            <Link to={link("/app/catalogue")}>
              {t("Voir le catalogue")} <ArrowRight size={16} />
            </Link>
          </div>
          {basket.error && (
            <p role="alert" className="error">
              {t(basket.error)}
            </p>
          )}
          {!page.catalogue ? (
            <p role="alert">
              {t("Les finitions n'ont pas pu être chargées. Réessayez.")}
            </p>
          ) : (
            <>
              {!page.catalogue.items.length && (
                <p role="status">{t("Aucun résultat.")}</p>
              )}
              <ul className="mk-collection">
                {page.catalogue.items.map((group, rank) => (
                  <FinishCard
                    key={group.id}
                    priority={rank < 2}
                    group={group}
                    basket={basket}
                    selected={selected}
                  />
                ))}
              </ul>
              <nav className="mk-next" aria-label={t("Finitions")}>
                {page.after && (
                  <Link className="button" to={results()}>
                    {t("Première page")}
                  </Link>
                )}
                {page.catalogue.next && (
                  <Link className="button" to={results(page.catalogue.next)}>
                    {t("Page suivante")}
                  </Link>
                )}
              </nav>
            </>
          )}
        </>
      ) : (
        history
      )}
    </main>
  );
}

function FinishCard({
  group,
  priority,
  basket,
  selected,
}: {
  group: FinishGroup;
  priority: boolean;
  basket: Basket;
  selected: Set<string>;
}) {
  const { t } = useT();
  const [expanded, setExpanded] = useState(false);
  const link = useCatalogueLinks();
  const product = link("/app/catalogue/" + group.id);
  const { name, size } = catalogueTitle(group.title);
  const shown = expanded ? group.finishes : group.finishes.slice(0, 3);
  return (
    <li>
      <Link
        to={product}
        className="mk-feature"
        tabIndex={-1}
        aria-hidden="true"
      >
        <div className="mk-frame">
          {group.image && (
            <img
              src={sized(group.image, 640)}
              srcSet={widths(group.image, [320, 640])}
              sizes={priority
                ? `(max-width: ${jeton("--rupture-820")}) ${jeton("--taille-46vw")}, (max-width: ${jeton("--rupture-1100")}) ${jeton("--taille-33vw")}, ${jeton("--taille-320")}`
                : "auto"}
              alt=""
              loading={priority ? "eager" : "lazy"}
              {...(priority && { fetchpriority: "high" })}
            />
          )}
        </div>
      </Link>
      <span className="mk-maker">
        <BrandLink vendor={group.vendor} />
      </span>
      <h2>
        <Link to={product}>{name}</Link>
      </h2>
      {size && <small>{size}</small>}
      <div
        className="mk-options"
        role="group"
        aria-label={t("Finition de {title}", { title: group.title })}
      >
        {shown.map((choice) => {
          const active = selected.has(choice.id);
          return (
            <button
              key={choice.id}
              type="button"
              aria-pressed={active}
              disabled={!basket.ready || basket.pending}
              onClick={() =>
                active
                  ? basket.remove(choice.id)
                  : basket.add(sampleItem(group, choice))
              }
            >
              {choice.color && (
                <span
                  className="mk-material"
                  style={{ backgroundColor: choice.color }}
                />
              )}
              {choice.finish || choice.sku || t("Échantillon")}
              {active ? <Check size={17} /> : <Plus size={16} />}
            </button>
          );
        })}
        {group.finishes.length > 3 && (
          <button
            type="button"
            className="mk-expand"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? t("Voir moins") : t("Voir plus")}
          </button>
        )}
        {group.more && (
          <Link to={product}>{t("Toutes les finitions du produit")}</Link>
        )}
      </div>
    </li>
  );
}
