import { coverVariant } from "../../domain/product-photos";
import { catalogueTitle } from "../../domain/dimensions";
import { Quantity } from "./Quantity";
import { ChoiceSelect } from "../ChoiceSelect";
import { RoomAllocation } from "./RoomAllocation";
import { shownError, type Shown } from "../../lib/browser-error";
import { KeyedError } from "../../lib/keyed-error";
import { dashed } from "../../domain/format";
import { useEffect, useState } from "react";
import { sized } from "./image";
import { FinishPicker } from "./FinishPicker";
import { CataloguePrice } from "../ProPrice";
import { cn } from "../../lib/utils";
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
  const catalogue = target?.catalogue;
  const [quote, setQuote] = useState<number | "new" | undefined>(catalogue?.id);
  const [loadedRooms, setLoadedRooms] = useState<{ id: number; rooms: { id: string; title: string }[] }>();
  const [roomError, setRoomError] = useState(false);
  const [retry, setRetry] = useState(0);
  const options = !catalogue ? target?.rooms
    : !quote ? undefined
    : quote === "new" ? []
    : quote === catalogue.id ? target?.rooms
    : loadedRooms?.id === quote ? loadedRooms.rooms : undefined;
  const [quantity, setQuantity] = useState(target?.qty ?? 1);
  const [rooms, setRooms] = useState<string[]>(target?.initial ? [target.initial] : []);
  const [parent, setParent] = useState("");
  const [value, setValue] = useState(req.variantId || "");

  useEffect(() => {
    if (typeof quote !== "number" || quote === catalogue?.id) return;
    const ctrl = new AbortController();
    fetch(`/app/catalog?kind=quote-rooms&devis=${quote}`, { signal: ctrl.signal })
      .then(async (response) => {
        if (!response.ok) throw Error();
        const result = await response.json();
        if (result.id !== quote || !Array.isArray(result.rooms)) throw Error();
        if (!ctrl.signal.aborted) setLoadedRooms(result);
      })
      .catch(() => { if (!ctrl.signal.aborted) setRoomError(true); });
    return () => ctrl.abort();
  }, [quote, catalogue?.id, retry]);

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

  const product = error ? (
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
  );
  const allocation = target && data && options && quote !== "new" && (
    <RoomAllocation project={catalogue ? undefined : target.project} options={options}
      rooms={rooms} setRooms={setRooms} qty={quantity} />
  );
  const footer = (
    <DialogFooter className="flex-col sm:items-center">
      <span className="mr-auto text-muted-foreground">
        {used ? (
          <span className="error">{t("Déjà proposée dans le devis")}</span>
        ) : (
          variant && <CataloguePrice cents={variant.price * quantity * Math.max(1, rooms.length)} className="inline" />
        )}
      </span>
      <Button type="button" disabled={!variant || used || rooms.length > 100 || (!!target && !options) || (!!req.optionTarget && !parent)} onClick={() => {
        req.optionTarget?.select(parent);
        target?.select(rooms, quantity, quote, options?.filter((r) => rooms.includes(r.id)).map((r) => r.title));
        onFinish(value);
      }}>
        {quote === "new" ? t("Créer le devis") : rooms.length > 1 ? t("Ajouter à {count} pièces", { count: rooms.length }) : req.action || t("Ajouter au devis")}
      </Button>
    </DialogFooter>
  );

  return (
    <Modal
      stable={catalogue ? undefined : target || req.optionTarget ? "lg" : "md"}
      footer={footer}
      className={cn(
        catalogue
          ? "catalogue-add-dialog data-[state=open]:animate-none data-[state=closed]:animate-none"
          : "quote-finish-dialog sm:max-w-(--taille-720)",
        catalogue?.variants === 1 && "catalogue-add-simple",
      )}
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
      {req.optionTarget && (
        <ChoiceSelect
          label={t("Option de")} inline value={parent} onChange={setParent}
          placeholder={t("Choisir le produit associé")} options={req.optionTarget.products}
        />
      )}
      {catalogue ? (
        <div className="finish-details">
          {product}
          {data && (
            <>
              <div className="finish-quote">
                <ChoiceSelect name="quote" label={t("Devis")} inline value={String(quote ?? "")} placeholder={t("Choisir…")}
                  options={[
                    ...catalogue.choices.map((q) => ({ value: String(q.id), label: q.title, detail: q.detail })),
                    { value: "new", label: t("Nouveau devis") },
                  ]}
                  onChange={(value) => {
                    const next = value === "new" ? "new" : Number(value);
                    if (next === quote) return;
                    setRooms([]);
                    setLoadedRooms(undefined);
                    setRoomError(false);
                    setQuote(next);
                  }} />
              </div>
              {allocation || (
                <div className="grid min-h-0 grid-rows-[auto_1fr] gap-3">
                  <span>{t("Pièces")}</span>
                  {roomError ? (
                    <div className="finish-notice" role="alert">
                      {t("Impossible de charger les pièces de ce devis.")}
                      <Button type="button" variant="link" onClick={() => { setRoomError(false); setRetry(retry + 1); }}>
                        {t("Réessayer")}
                      </Button>
                    </div>
                  ) : (
                    <div className="finish-notice" role="status">
                      {!quote ? t("Choisissez un devis pour afficher ses pièces.")
                        : quote === "new" ? t("Vous pourrez choisir la pièce dans le nouveau devis.")
                        : t("Chargement…")}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      ) : <>{product}{allocation}</>}
    </Modal>
  );
}

const isTaken = (
  v: { id: string; title: string },
  title: string,
  taken: Set<string>,
) => taken.has(v.id) || taken.has(dashed(`${title} - ${v.title}`));
