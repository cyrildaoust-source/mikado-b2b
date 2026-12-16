import { useEffect, useState } from "react";
import { Bookmark, Check, Columns2, Minus, Plus } from "lucide-react";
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
  const enabled = !!app?.canQuote && !!user && app.user?.role !== "admin";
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
  return { enabled, ids, dialog, setDialog, toggle };
}
type Choices = ReturnType<typeof useProductChoices>;

export function ProductChoices({ choices, id, title }: { choices: Choices; id: string; title: string }) {
  const { t } = useT();
  if (!choices.enabled) return null;
  const saved = choices.ids.favorites.includes(id);
  const compared = choices.ids.compare.includes(id);
  return (
    <div className="product-choices">
      <Button variant="secondary" type="button" className="save-product" aria-pressed={saved}
        title={saved ? t("Retirer des favoris") : t("Enregistrer dans les favoris")}
        aria-label={t("Favoris · {title}", { title })} onClick={() => choices.toggle("favorites", id)}>
        <Bookmark size={18} fill={saved ? "currentColor" : "none"} aria-hidden="true" />
      </Button>
      <Button variant="secondary" type="button" className="compare-product" aria-pressed={compared}
        aria-label={t("Comparer · {title}", { title })} onClick={() => choices.toggle("compare", id)}>
        {compared ? <Check size={15} aria-hidden="true" /> : <Columns2 size={15} aria-hidden="true" />}
        {t("Comparer")}
      </Button>
    </div>
  );
}

export function ChoiceLists({ choices, target }: { choices: Choices; target: string | null }) {
  const { t } = useT();
  if (!choices.enabled) return null;
  const { ids, dialog, setDialog } = choices;
  return (
    <>
      <Button variant="secondary" type="button" className="choice-list" onClick={() => setDialog("favorites")}>
        <Bookmark size={16} aria-hidden="true" />{t("Favoris")}{ids.favorites.length > 0 && ` · ${ids.favorites.length}`}
      </Button>
      {ids.compare.length > 0 && <Button variant="secondary" type="button" className="choice-list" onClick={() => setDialog("compare")}>
        <Columns2 size={16} aria-hidden="true" />{t("Comparer")} · {ids.compare.length}
      </Button>}
      {dialog && <ChoiceDialog list={dialog} choices={choices} target={target} />}
    </>
  );
}

function ChoiceDialog({ list, choices, target }: { list: List; choices: Choices; target: string | null }) {
  const { t, lang } = useT();
  const saved = list === "favorites";
  const ids = choices.ids[list];
  const { data, load, state } = useFetcher<typeof import("../../routes/app.favoris").loader>();
  const path = "/app/favoris?" + ids.map((id) => `id=${id}`).join("&");
  useEffect(() => { if (ids.length) void load(path); }, [path, load, ids.length]);
  const keepQuote = catalogueLinks(target);
  return (
    <Modal title={saved ? t("Favoris") : t("Comparer")} wide onClose={() => choices.setDialog(null)}>
      <p className="muted">{saved
        ? t("Les favoris sont enregistrés sur cet appareil, séparément des devis et des échantillons.")
        : t("Comparez jusqu’à quatre produits.")}</p>
      {!ids.length ? <p>{t("Aucun produit sélectionné.")}</p>
        : !data || state !== "idle" ? <p role="status">{t("Chargement…")}</p>
        : data.error ? <Button variant="secondary" type="button" onClick={() => load(path)}>{t("Réessayer")}</Button>
        : <div className="choice-grid">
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
                </> : <p>{t("Produit indisponible")}</p>}
                <Button variant="secondary" type="button" onClick={() => choices.toggle(list, id)}>
                  {saved ? t("Retirer des favoris") : t("Retirer")}
                </Button>
              </div>
            );
          })}
        </div>}
    </Modal>
  );
}

export function Quantity({ title, value, onChange }: {
  title: string;
  value?: number;
  onChange?: (qty: number) => void;
}) {
  const { t } = useT();
  const [local, setLocal] = useState(1);
  const qty = value ?? local;
  const setQty = onChange ?? setLocal;
  return (
    <div className="card-quantity" role="group" aria-label={t("Quantité {name}", { name: title })}>
      <input type="hidden" name="qty" value={qty} />
      <Button variant="secondary" type="button" disabled={qty === 1} aria-label={t("Moins")} onClick={() => setQty(qty - 1)}>
        <Minus size={14} aria-hidden="true" />
      </Button>
      <output>{qty}</output>
      <Button variant="secondary" type="button" disabled={qty === 10000} aria-label={t("Plus")} onClick={() => setQty(qty + 1)}>
        <Plus size={14} aria-hidden="true" />
      </Button>
    </div>
  );
}
