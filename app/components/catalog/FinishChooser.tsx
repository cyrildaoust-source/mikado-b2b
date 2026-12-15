import { shownError, type Shown } from "../../lib/browser-error";
import { KeyedError } from "../../lib/keyed-error";
import { dashed } from "../../domain/format";
import { useEffect, useRef, useState } from "react";
import { sized } from "./image";
import { FinishPicker } from "./FinishPicker";
import { CataloguePrice } from "../ProPrice";
import { useT } from "../../i18n/react";
import { LIBELLES } from "../../i18n/libelles";

/** Ce qu'il faut pour choisir la finition d'une carte du catalogue. */
export type FinishRequest = {
  numericId: string;
  title: string;
  /** Variante proposée d'abord. */
  variantId?: string;
  /** Variantes déjà proposées pour ce produit du devis (identifiant ou désignation). */
  taken?: string[];
  /** Texte du bouton, « Ajouter dans Salon » par exemple. */
  action?: string;
};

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

let show: ((r: FinishRequest, done: (id: string | null) => void) => void) | null =
  null;

/** Demande la finition d'un produit. Rend l'identifiant de la variante choisie,
 * ou null si on referme la fenêtre. Sans fenêtre montée, garde la variante proposée. */
export function chooseFinish(r: FinishRequest): Promise<string | null> {
  return new Promise((resolve) =>
    show ? show(r, resolve) : resolve(r.variantId || null),
  );
}

/** La fenêtre de choix de finition, montée une fois dans la mise en page. */
export function FinishChooserHost() {
  const { t } = useT();
  const [req, setReq] = useState<FinishRequest | null>(null);
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<Shown | null>(null);
  const [value, setValue] = useState("");
  const done = useRef<((id: string | null) => void) | null>(null);
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    show = (r, resolve) => {
      done.current?.(null);
      done.current = resolve;
      setReq(r);
      setData(null);
      setError(null);
      setValue(r.variantId || "");
    };
    return () => {
      show = null;
    };
  }, []);
  useEffect(() => {
    if (!req) return;
    ref.current?.showModal();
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
        const free = loaded.variants.find((v) => !isTaken(v, loaded.title, taken));
        setValue((current) =>
          loaded.variants.some((v) => v.id === current) &&
          !isTaken(loaded.variants.find((v) => v.id === current)!, loaded.title, taken)
            ? current
            : free?.id || loaded.variants[0]?.id || "",
        );
        setData(loaded);
      })
      .catch((e) => {
        if (ctrl.signal.aborted) return;
        setError(shownError(e, "Les finitions n'ont pas pu être chargées. Réessayez."));
      });
    return () => ctrl.abort();
  }, [req]);

  const finish = (id: string | null) => {
    done.current?.(id);
    done.current = null;
    ref.current?.close();
    setReq(null);
  };
  const taken = new Set(req?.taken || []);
  const variant = data?.variants.find((v) => v.id === value);
  const used = !!variant && !!data && isTaken(variant, data.title, taken);
  const image = variant?.image || data?.image || "";

  return (
    <dialog
      ref={ref}
      className="finish-dialog"
      aria-label={req ? t("Finition de {title}", { title: req.title }) : t("Finition")}
      onCancel={(e) => {
        e.preventDefault();
        finish(null);
      }}
      // Un clic sur le fond, hors de la fenêtre, la referme.
      onClick={(e) => {
        if (e.target !== e.currentTarget) return;
        const r = e.currentTarget.getBoundingClientRect();
        if (
          e.clientX < r.left ||
          e.clientX > r.right ||
          e.clientY < r.top ||
          e.clientY > r.bottom
        )
          finish(null);
      }}
    >
      {req && (
        <>
          <header className="modal-head">
            <h2>
              <small>{data?.vendor || t("Finition")}</small>
              {req.title}
            </h2>
            <button type="button" onClick={() => finish(null)}>
              {t(LIBELLES.fermer)}
            </button>
          </header>
          {error ? (
            <p role="alert" className="error">
              {t(error.text, error.vars)}
            </p>
          ) : !data ? (
            <div className="finish-loading">
              <span aria-hidden="true" />
              <p role="status">{t("Chargement des finitions…")}</p>
            </div>
          ) : (
            <div className="finish-body">
              <div className="finish-photo">
                {image && <img src={sized(image, 400)} alt={data.imageAlt} />}
              </div>
              <div className="finish-choice">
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
          <footer className="modal-actions">
            <span>
              {used ? (
                <span className="error">{t("Déjà proposée dans le devis")}</span>
              ) : (
                variant && (
                  <>
                    <CataloguePrice cents={variant.price} className="inline" />
                  </>
                )
              )}
            </span>
            <button
              type="button"
              className="primary"
              disabled={!variant || used}
              onClick={() => finish(value)}
            >
              {req.action || t("Ajouter au devis")}
            </button>
          </footer>
        </>
      )}
    </dialog>
  );
}

const isTaken = (
  v: { id: string; title: string },
  title: string,
  taken: Set<string>,
) => taken.has(v.id) || taken.has(dashed(`${title} - ${v.title}`));
