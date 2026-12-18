import { useEffect, useRef, useState } from "react";
import { XIcon } from "lucide-react";
import { BrandLink } from "../catalog/BrandLink";
import { Link, useFetcher } from "react-router";
import { useCatalogueLinks } from "../catalog/QuoteDestination";
import { tidy } from "../../domain/typography";
import type { SampleItemInput } from "../../domain/samples";
import { sized } from "../catalog/image";
import { Modal, ConfirmDialog } from "../ui/LazyDialogs";
import { useToast } from "../ui/Toast";
import { useAutoDismiss } from "../useAutoDismiss";
import { useT } from "../../i18n/react";
import { RadioGroup, RadioGroupItem } from "~/components/ui/radio-group";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { URL_PANIER, blank, type Basket, type Result, type useBasketActions } from "./useSampleBasket";

/** Liste du panier et envoi, après récapitulatif. */
export function SampleBasketList({
  basket,
  onNavigate,
  onSent,
}: {
  basket: ReturnType<typeof useBasketActions>;
  onNavigate?: () => void;
  onSent?: () => void;
}) {
  const { t, longDate } = useT();
  const toast = useToast();
  const keepQuote = useCatalogueLinks();
  const send = useFetcher<Result>();
  const { draft, save } = basket;
  const [removed, setRemoved] = useState<SampleItemInput | null>(null);
  const reviewing = useRef(false);
  const [review, setReview] = useState<(Basket & { draft: typeof blank }) | null>(null);
  const items = basket.items ?? [];
  const busy = basket.pending || send.state !== "idle";
  const undoItem = removed && !busy && !items.some((i) => i.variantId === removed.variantId) ? removed : null;
  const closeUndo = () => setRemoved(null);
  const pause = useAutoDismiss(undoItem, closeUndo);
  useEffect(() => {
    if (!reviewing.current || basket.pending) return;
    reviewing.current = false;
    setReview(basket.current?.items.length ? { ...basket.current, draft } : null);
  }, [basket.current, basket.pending, draft]);
  useEffect(() => {
    if (send.state !== "idle" || !send.data) return;
    setReview(null);

    if (send.data.sent) {
      save(blank);
      setRemoved(null);
      onSent?.();
      toast(t("Demande {sent} envoyée à Mikado Pro.", { sent: send.data.sent }));
    } else if (send.data.error) basket.refresh();
  }, [send.state, send.data]);

  if (basket.items === null) return <p className="muted" aria-busy="true">{t("Chargement…")}</p>;

  // Le dialogue rend le reste de la page inerte, y compris le bandeau global.
  const undo = undoItem && (
    <div className="toast-region" role="status">
      <div className="app-toast flex flex-wrap items-center gap-2 rounded-lg bg-background p-2 shadow-lg" {...pause}>
        <span className="mr-auto">{t("Échantillon retiré.")}</span>
        <Button
          variant="secondary"
          type="button"
          onClick={() => {
            closeUndo();
            basket.add(undoItem);
          }}
        >
          {t("Annuler")}
        </Button>
        <Button variant="ghost" type="button" size="icon" aria-label={t("Fermer")} onClick={closeUndo}>
          <XIcon />
        </Button>
      </div>
    </div>
  );

  if (!items.length)
    return (
      <>
        {undo}
        <p className="muted">
          {busy ? t("Chargement…") : t("Aucun échantillon dans votre sélection.")}
        </p>
      </>
    );

  return (
    <div className="sample-basket">
      <div className="sample-basket-selection">
        <ul className="sample-basket-items">
          {items.map((i) => (
            <li key={i.variantId}>
              {i.image ? <img src={sized(i.image, 120)} alt="" loading="lazy" /> : <span className="thumb" />}
              <span className="sample-basket-what">
                <small className="muted">
                  <BrandLink vendor={i.vendor} />
                </small>
                <Link
                  to={keepQuote(`/app/catalogue/${i.productId.split("/").pop()}?variante=${i.variantId.split("/").pop()}`)}
                  onClick={onNavigate}
                >
                  {tidy(i.title)}
                </Link>
                {(i.finish || i.sku) && (
                  <small>{[i.finish, i.sku && t("réf. {sku}", { sku: i.sku })].filter(Boolean).join(" · ")}</small>
                )}
              </span>
              <Button
                variant="link"
                type="button"
                aria-label={t("Retirer {title}", { title: [i.title, i.finish].filter(Boolean).join(" · ") })}
                disabled={busy || !basket.ready}
                onClick={() => {
                  basket.remove(i.variantId);
                  setRemoved(i);
                }}
              >
                {t("Retirer")}
              </Button>
            </li>
          ))}
        </ul>
        {undo}
      </div>
      <form
        className="sample-basket-form"
        method="post"
        onSubmit={(e) => {
          e.preventDefault();

          if (busy || !basket.ready) return;
          reviewing.current = true;
          basket.refresh();
        }}
      >
        <RadioGroup
          asChild
          name="delivery"
          disabled={!basket.ready}
          value={draft.delivery}
          onValueChange={(delivery) => save({ ...draft, delivery })}
          className="flex flex-wrap"
        >
          <fieldset className="samples-delivery">
            <legend>{t("Remise")}</legend>
            <label className="check">
              <RadioGroupItem value="magasin" />
              {t("Je passe au magasin d'Uccle")}
            </label>
            <label className="check">
              <RadioGroupItem value="envoi" />
              {t("À m'envoyer")}
            </label>
          </fieldset>
        </RadioGroup>
        <label>
          {t("Projet (facultatif)")}
          <Input name="project" readOnly={!basket.ready} maxLength={120} value={draft.project}
            onChange={(e) => save({ ...draft, project: e.target.value })} />
        </label>
        <label>
          {t("À recevoir avant le (facultatif)")}
          <Input type="date" name="before" readOnly={!basket.ready} value={draft.before}
            min={basket.ready ? new Date().toISOString().slice(0, 10) : undefined}
            onChange={(e) => save({ ...draft, before: e.target.value })} />
        </label>
        <label>
          {t("Message (facultatif)")}
          <Input name="note" readOnly={!basket.ready} maxLength={1000} value={draft.note}
            onChange={(e) => save({ ...draft, note: e.target.value })} />
        </label>
        {(send.data?.error || basket.error) && (
          <p className="error" role="alert">
            {t((send.data?.error || basket.error)!)}
          </p>
        )}
        <Button disabled={busy || !basket.ready} aria-busy={busy || undefined}>
          {items.length > 1
            ? t("Demander {n} échantillons", { n: items.length })
            : t("Demander {n} échantillon", { n: items.length })}
        </Button>
      </form>
      {review && (
        <ConfirmDialog
          title={t("Envoyer la demande ?")}
          confirmLabel={t("Envoyer à Mikado Pro")}
          busy={busy}
          onClose={() => setReview(null)}
          onConfirm={() => {
            send.submit({ ...review.draft, intent: "send", version: review.version }, { method: "post", action: URL_PANIER });
          }}
        >
          <p>
            {review.items.length > 1
              ? t("{n} échantillons partent chez Mikado Pro, qui vous prévient quand ils sont prêts.", { n: review.items.length })
              : t("{n} échantillon part chez Mikado Pro, qui vous prévient quand il est prêt.", { n: review.items.length })}
          </p>
          <ul className="sample-basket-recap">
            {review.items.map((i) => (
              <li key={i.variantId}>
                <BrandLink vendor={i.vendor} /> · {tidy(i.title)}
                {i.finish ? ` · ${i.finish}` : ""}
              </li>
            ))}
          </ul>
          <dl className="sample-basket-details">
            {review.draft.project.trim() && (
              <div><dt>{t("Projet")}</dt><dd>{review.draft.project.trim()}</dd></div>
            )}
            <div>
              <dt>{t("Remise")}</dt>
              <dd>{review.draft.delivery === "envoi" ? t("À m'envoyer") : t("Je passe au magasin d'Uccle")}</dd>
            </div>
            {review.draft.before && (
              <div><dt>{t("À recevoir avant le")}</dt><dd>{longDate(review.draft.before)}</dd></div>
            )}
            {review.draft.note.trim() && (
              <div><dt>{t("Votre message")}</dt><dd>{review.draft.note.trim()}</dd></div>
            )}
          </dl>
        </ConfirmDialog>
      )}
    </div>
  );
}

/** Panneau latéral de la fiche. */
export function SampleBasketPanel({
  basket,
  onClose,
}: {
  basket: ReturnType<typeof useBasketActions>;
  onClose: () => void;
}) {
  const { t } = useT();
  const keepQuote = useCatalogueLinks();

  return (
    <Modal title={t("Échantillons à demander")} onClose={onClose} stable="xl" className="sample-basket-panel" footer={
      <p className="sample-basket-foot">
        <Link to={keepQuote("/app/echantillons")}>{t("Choisir des finitions")}</Link> · <Link to={keepQuote("/app/echantillons?onglet=demandes")}>{t("Suivre mes demandes")}</Link>
      </p>
    }>
      <SampleBasketList key={basket.current?.userId} basket={basket} onNavigate={onClose} />
    </Modal>
  );
}
