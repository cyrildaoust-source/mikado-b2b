import { coverVariant } from "../../domain/product-photos";
import { catalogueTitle } from "../../domain/dimensions";
import { Quantity } from "./ProductChoices";
import { RoomAllocation } from "./RoomAllocation";
import { shownError, type Shown } from "../../lib/browser-error";
import { KeyedError } from "../../lib/keyed-error";
import { dashed } from "../../domain/format";
import { useEffect, useState } from "react";
import { sized } from "./image";
import { FinishPicker } from "./FinishPicker";
import { CataloguePrice } from "../ProPrice";
import { useT } from "../../i18n/react";
import { Modal } from "../quote/Modal";
import { DialogFooter } from "../ui/dialog";
import { Button } from "~/components/ui/button";
import { Skeleton } from "~/components/ui/skeleton";

import type { FinishRequest } from "./FinishChooser";

type Loaded = {
  title: string;
  vendor: string;
  image: string;
  imageAlt: string;
  options: { name: string; values: string[] }[];
  variants: {
    id: string;
    title: string;
    price: number;
    image: string;
    options: { name: string; value: string }[];
  }[];
};

export default function FinishDialog({ req, onFinish }: {
  req: FinishRequest;
  onFinish: (id: string | null) => void;
}) {
  const { t } = useT();
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<Shown | null>(null);
  const target = req.destination;
  const [quantity, setQuantity] = useState(target?.qty ?? 1);
  const [rooms, setRooms] = useState<string[]>(target?.initial ? [target.initial] : []);
  const [value, setValue] = useState(req.variantId || "");

  useEffect(() => {
    const ctrl = new AbortController();
    const url = new URL("/app/catalog", location.origin);
    url.searchParams.set("kind", "product");
    url.searchParams.set("produit", req.numericId);
    fetch(url, { signal: ctrl.signal })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new KeyedError(d.error || "Les finitions n'ont pas pu être chargées. Réessayez.", d.vars);
        // SAFETY: la route des finitions renvoie un Loaded quand la réponse est ok.
        const loaded = d as Loaded;
        const taken = new Set(req.taken || []);
        const free = loaded.variants.filter((v) => !isTaken(v, loaded.title, taken));
        setValue((current) =>
          free.find((v) => v.id === current)?.id ||
          coverVariant(loaded.image, free)?.id ||
          free[0]?.id || loaded.variants[0]?.id || "",
        );
        setData(loaded);
      })
      .catch((e) => {
        if (ctrl.signal.aborted) return;
        setError(shownError(e, "Les finitions n'ont pas pu être chargées. Réessayez."));
      });
    return () => ctrl.abort();
  }, [req]);

  const taken = new Set(req.taken || []);
  const variant = data?.variants.find((v) => v.id === value);
  const used = !!variant && !!data && isTaken(variant, data.title, taken);
  const image = variant?.image || data?.image || "";
  const { name, size } = catalogueTitle(req.title);

  return (
    <Modal
      className="sm:max-w-(--taille-720)"
      onClose={() => onFinish(null)}
      title={
        <>
          <span className="mb-1 block text-xs font-normal text-muted-foreground">
            {data?.vendor || t("Finition")}
          </span>
          {name}
          {size && <span className="block text-sm font-normal text-muted-foreground">{size}</span>}
        </>
      }
    >
      {error ? (
        <p role="alert" className="error">
          {t(error.text, error.vars)}
        </p>
      ) : !data ? (
        <div className="finish-body" role="status">
          <span className="sr-only">{t("Chargement des finitions…")}</span>
          <Skeleton aria-hidden="true" className="finish-photo" />
          <div className="finish-choice" aria-hidden="true">
            <Skeleton className="h-4 w-2/3" />
            <div className="flex gap-2">
              <Skeleton className="h-9 w-1/4" />
              <Skeleton className="h-9 w-1/3" />
              <Skeleton className="h-9 w-1/4" />
            </div>
          </div>
        </div>
      ) : (
        <div className="finish-body">
          <div className="finish-photo">
            {image && <img src={sized(image, 400)} alt={variant?.image && variant.title !== "Default Title" ? `${data.title} — ${variant.title}` : data.imageAlt} />}
          </div>
          <div className="finish-choice" role="group" aria-label={t("Finition de {title}", { title: req.title })}>
            {target && <div className="finish-count">
              <span>{t("Quantité")}</span>
              <Quantity title={req.title} value={quantity} onChange={setQuantity} />
            </div>}
            <FinishPicker
              options={data.options}
              variants={data.variants}
              value={value}
              onChange={setValue}
              taken={(id) => {
                const v = data.variants.find((x) => x.id === id);
                return !!v && isTaken(v, data.title, taken);
              }}
            />
          </div>
        </div>
      )}
      {target && data && (
        <RoomAllocation project={target.project} options={target.rooms} rooms={rooms} setRooms={setRooms} qty={quantity} />
      )}
      <DialogFooter className="flex-col sm:items-center">
        <span className="mr-auto text-muted-foreground">
          {used ? (
            <span className="error">{t("Déjà proposée dans le devis")}</span>
          ) : (
            variant && <CataloguePrice cents={variant.price * quantity * Math.max(1, rooms.length)} className="inline" />
          )}
        </span>
        <Button type="button" disabled={!variant || used || rooms.length > 100} onClick={() => {
          target?.select(rooms, quantity);
          onFinish(value);
        }}>
          {rooms.length > 1 ? t("Ajouter à {count} pièces", { count: rooms.length }) : req.action || t("Ajouter au devis")}
        </Button>
      </DialogFooter>
    </Modal>
  );
}

const isTaken = (
  v: { id: string; title: string },
  title: string,
  taken: Set<string>,
) => taken.has(v.id) || taken.has(dashed(`${title} - ${v.title}`));
