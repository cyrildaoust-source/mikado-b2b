import { useEffect, useRef, useState } from "react";
import { Bookmark, Check, Columns2 } from "lucide-react";
import { Link, useFetcher, useRouteLoaderData } from "react-router";
import { translateLead } from "../../i18n/core";
import { useT } from "../../i18n/react";
import { catalogueLinks } from "../../domain/add-target";
import { Button } from "../ui/button";
import { brandHref } from "../../domain/relations";
import { CataloguePrice } from "../ProPrice";
import { Modal } from "../ui/LazyDialogs";
import { useToast } from "../ui/Toast";
import { CatalogueTitle } from "./CatalogueGrid";
import { sized } from "./image";

type List = "favorites" | "compare";

function read(key: string) {
  try {
    return (localStorage.getItem(key) ?? "").split(",").filter((id) => /^\d{1,20}$/.test(id));
  } catch {
    return [];
  }
}

export function useProductChoices() {
  const app = useRouteLoaderData<typeof import("../../routes/app").loader>("routes/app");
  const { t } = useT();
  const toast = useToast();
  const user = app?.user?.id;
  const enabled = !!app?.user && (app.canQuote || app.user.role === "admin");
  const prefix = `mikado-catalogue-${user}-`;
  const [ids, setIds] = useState<Record<List, string[]>>({ favorites: [], compare: [] });
  const [dialog, setDialog] = useState<List | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const sync = () => setIds({
      favorites: read(prefix + "favorites").slice(0, 60),
      compare: read(prefix + "compare").slice(0, 4),
    });
    sync();
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [enabled, prefix]);
  const toggle = (list: List, id: string) => {
    const current = ids[list];
    const remove = current.includes(id);
    if (!remove && current.length >= (list === "compare" ? 4 : 60)) {
      toast(list === "compare" ? t("Comparez jusqu’à quatre produits.") : t("Vos 60 favoris sont remplis."));
      setDialog(list);
      return;
    }
    const next = remove ? current.filter((x) => x !== id) : [...current, id];
    setIds({ ...ids, [list]: next });
    try {
      localStorage.setItem(prefix + list, next.join(","));
    } catch {
      toast(t("Ce choix restera sur cette page uniquement."));
    }
  };
  return { enabled, canQuote: !!app?.canQuote, ids, dialog, setDialog, toggle };
}
type Choices = ReturnType<typeof useProductChoices>;

export function ProductChoices({ choices, id, title, detail }: { choices: Choices; id: string; title: string; detail?: boolean }) {
  const { t } = useT();
  if (!choices.enabled) return null;
  const saved = choices.ids.favorites.includes(id);
  const compared = choices.ids.compare.includes(id);
  return (
    <div className="product-choices">
      <Button variant="secondary" type="button" className="save-product" aria-pressed={saved}
        title={saved ? t("Retirer des favoris") : t("Enregistrer dans les favoris")}
        aria-label={detail ? undefined : t("Favoris · {title}", { title })} onClick={() => choices.toggle("favorites", id)}>
        <Bookmark size={18} fill={saved ? "currentColor" : "none"} aria-hidden="true" />
        {detail && (saved ? t("Enregistré") : t("Enregistrer"))}
      </Button>
      <Button variant="secondary" type="button" className="compare-product" aria-pressed={compared}
        aria-label={t("Comparer · {title}", { title })} onClick={() => choices.toggle("compare", id)}>
        {compared ? <Check size={15} aria-hidden="true" /> : <Columns2 size={15} aria-hidden="true" />}
        {t("Comparer")}
      </Button>
    </div>
  );
}

export function ChoiceLists({ choices, target, detail }: { choices: Choices; target: string | null; detail?: boolean }) {
  const { t } = useT();
  if (!choices.enabled) return null;
  const { ids, dialog, setDialog } = choices;
  return (
    <>
      {!detail && <Button variant="secondary" type="button" className="choice-list" onClick={() => setDialog("favorites")}>
        <Bookmark size={16} aria-hidden="true" />{t("Favoris")}{ids.favorites.length > 0 && ` · ${ids.favorites.length}`}
      </Button>}
      {ids.compare.length >= (detail ? 2 : 1) && <Button variant="secondary" type="button" className="choice-list" onClick={() => setDialog("compare")}>
        <Columns2 size={16} aria-hidden="true" />{detail ? t("Voir la comparaison") : t("Comparer")} · {ids.compare.length}
      </Button>}
      {dialog && <ChoiceDialog list={dialog} choices={choices} target={target} />}
    </>
  );
}

function ChoiceDialog({ list, choices, target }: { list: List; choices: Choices; target: string | null }) {
  const { t, lang } = useT();
  const saved = list === "favorites";
  const ids = choices.ids[list];
  const [initialCount] = useState(ids.length);
  const requested = useRef<string[]>([]);
  const { data, load, state } = useFetcher<typeof import("../../routes/app.favoris").loader>();
  const path = "/app/favoris?" + ids.map((id) => `id=${id}`).join("&");
  // Un retrait garde les fiches déjà chargées. Un ajout dans un autre onglet
  // ou une nouvelle ouverture demande les prix et les disponibilités à jour.
  useEffect(() => {
    const added = ids.some((id) => !requested.current.includes(id));
    requested.current = ids;
    if (added) void load(path);
  }, [path, load, ids]);
  const keepQuote = catalogueLinks(target);
  const width = initialCount <= 1 ? "sm:max-w-sm" : initialCount === 2 ? "sm:max-w-xl"
    : initialCount === 3 ? "sm:max-w-3xl" : "sm:max-w-5xl";
  return (
    <Modal title={saved ? t("Favoris") : t("Comparer")} className={width}
      stable={!initialCount ? "sm" : initialCount > 4 ? "xl" : "lg"} onClose={() => choices.setDialog(null)}>
      <p className="muted">{saved
        ? t("Les favoris sont enregistrés sur cet appareil, séparément des devis.")
        : t("Comparez jusqu’à quatre produits.")}</p>
      {!ids.length ? <p>{t("Aucun produit sélectionné.")}</p>
        : !data || (data.error && state !== "idle") ? <p role="status">{t("Chargement…")}</p>
        : data.error ? <Button variant="secondary" type="button" onClick={() => load(path)}>{t("Réessayer")}</Button>
        : <div className="choice-grid" data-single={initialCount === 1} aria-busy={state !== "idle"}>
          {ids.map((id) => {
            const p = data.items.find((product) => product.numericId === id);
            return (
              <div key={id}>
                {p ? <>
                  <Link to={keepQuote(brandHref(p.vendor, { pieces: p.sparePart }))} onClick={() => choices.setDialog(null)}>{p.vendor}</Link>
                  <Link to={keepQuote(`/app/catalogue/${id}`)} onClick={() => choices.setDialog(null)}>
                    {p.image && <img alt="" src={sized(p.image, 450)} />}
                    <CatalogueTitle title={p.title} />
                  </Link>
                  <CataloguePrice cents={p.minPrice} from={p.maxPrice > p.minPrice} />
                  <span>{p.leadTime ? translateLead(lang, p.leadTime) : t("Délai à confirmer")}</span>
                  <span>{p.variants > 1 ? t("{variants} finitions", { variants: p.variants }) : p.variantTitle}</span>
                </> : <p>{state === "idle" ? t("Produit indisponible") : t("Chargement…")}</p>}
                <Button variant="secondary" type="button" onClick={(event) => {
                  const card = event.currentTarget.parentElement;
                  const next = card?.nextElementSibling ?? card?.previousElementSibling;
                  next?.querySelector("button")?.focus({ preventScroll: true });
                  choices.toggle(list, id);
                }}>
                  {saved ? t("Retirer des favoris") : t("Retirer")}
                </Button>
              </div>
            );
          })}
        </div>}
    </Modal>
  );
}

export { Quantity } from "./Quantity";
