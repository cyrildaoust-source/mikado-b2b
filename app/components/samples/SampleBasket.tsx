import { useEffect, useRef, useState } from "react";
import { BrandLink } from "../catalog/BrandLink";
import { Link, useFetcher } from "react-router";
import { tidy } from "../../domain/typography";
import type { SampleItemInput } from "../../domain/samples";
import { clearSelection, readSelection } from "../../lib/selection";
import { sized } from "../catalog/image";
import { Modal, ConfirmDialog } from "../ui/LazyDialogs";
import { useToast } from "../ui/Toast";
import { useT } from "../../i18n/react";
import { RadioGroup, RadioGroupItem } from "~/components/ui/radio-group";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";

// Panier d'échantillons en base (audit architecte, constat 11, 15/12/2026).

const URL_PANIER = "/app/echantillons/panier";
type Result = { ok?: boolean; error?: string; sent?: string; added?: string };

/**
 * Panier partagé par la fiche et la page Sélection. À la première visite,
 * l'ancienne sélection gardée dans ce navigateur rejoint le panier.
 */
export function useSampleBasket() {
  const list = useFetcher<{ items: SampleItemInput[] }>({ key: "panier-echantillons" });
  const write = useFetcher<Result>();
  // Une reprise tardive ne doit pas annuler un ajout lancé entre-temps.
  const migration = useFetcher<Result>();
  useEffect(() => {
    if (list.state === "idle" && !list.data) list.load(URL_PANIER);
  }, []);
  useEffect(() => {
    let active = true;

    void readSelection().then((old) => {
      if (!active || !old.length) return;

      migration.submit(
        { intent: "import", items: JSON.stringify(old) },
        { method: "post", action: URL_PANIER },
      );
    });

    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (migration.state === "idle" && migration.data?.ok) clearSelection();
  }, [migration.state, migration.data]);
  const items = list.data?.items ?? null;
  return {
    items,
    pending: write.state !== "idle",
    error: write.data?.error,
    add: (item: SampleItemInput) =>
      write.submit({ intent: "add", item: JSON.stringify(item) }, { method: "post", action: URL_PANIER }),
    remove: (variantId: string) =>
      write.submit({ intent: "remove", variant: variantId }, { method: "post", action: URL_PANIER }),
  };
}

/** Liste du panier et envoi, après récapitulatif. */
export function SampleBasketList({ basket }: { basket: ReturnType<typeof useSampleBasket> }) {
  const { t } = useT();
  const toast = useToast();
  const send = useFetcher<Result>();
  const form = useRef<HTMLFormElement>(null);
  const [confirm, setConfirm] = useState(false);
  const items = basket.items ?? [];
  useEffect(() => {
    if (send.state !== "idle" || !send.data) return;
    setConfirm(false);
    if (send.data.sent) {
      form.current?.reset();
      toast(t("Demande {sent} envoyée à Mikado Pro.", { sent: send.data.sent }));
    }
  }, [send.state, send.data]);
  if (basket.items === null) return <p className="muted" aria-busy="true">{t("Chargement…")}</p>;
  if (!items.length)
    return (
      <p className="muted">
        {t("Aucun échantillon. Sur une fiche, choisissez une finition puis « Échantillon ».")}
      </p>
    );
  return (
    <div className="sample-basket">
      <ul className="sample-basket-items">
        {items.map((i) => (
          <li key={i.variantId}>
            {i.image ? <img src={sized(i.image, 120)} alt="" loading="lazy" /> : <span className="thumb" />}
            <span className="sample-basket-what">
              <small className="muted">
                <BrandLink vendor={i.vendor} />
              </small>
              <Link to={`/app/catalogue/${i.productId.split("/").pop()}?variante=${i.variantId.split("/").pop()}`}>
                {tidy(i.title)}
              </Link>
              {(i.finish || i.sku) && (
                <small>{[i.finish, i.sku && t("réf. {sku}", { sku: i.sku })].filter(Boolean).join(" · ")}</small>
              )}
            </span>
            <Button variant="link"
              type="button"
              aria-label={t("Retirer {title}", { title: i.title })}
              onClick={() => {
                basket.remove(i.variantId);
                toast(t("Échantillon retiré."), () => basket.add(i));
              }}
            >
              {t("Retirer")}
            </Button>
          </li>
        ))}
      </ul>
      <form
        ref={form}
        className="sample-basket-form"
        onSubmit={(e) => {
          e.preventDefault();
          setConfirm(true);
        }}
      >
        <RadioGroup asChild name="delivery" defaultValue="magasin" className="flex flex-wrap">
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
          <Input name="project" maxLength={120} />
        </label>
        <label>
          {t("À recevoir avant le (facultatif)")}
          <Input type="date" name="before" />
        </label>
        <label>
          {t("Message (facultatif)")}
          <Input name="note" maxLength={1000} />
        </label>
        {(send.data?.error || basket.error) && (
          <p className="error" role="alert">
            {t((send.data?.error || basket.error)!)}
          </p>
        )}
        <Button disabled={send.state !== "idle"}>
          {items.length > 1
            ? t("Demander {n} échantillons", { n: items.length })
            : t("Demander {n} échantillon", { n: items.length })}
        </Button>
      </form>
      {confirm && (
        <ConfirmDialog
          title={t("Envoyer la demande ?")}
          confirmLabel={t("Envoyer à Mikado Pro")}
          busy={send.state !== "idle"}
          onClose={() => setConfirm(false)}
          onConfirm={() => {
            const data = new FormData(form.current!);
            data.set("intent", "send");
            send.submit(data, { method: "post", action: URL_PANIER });
          }}
        >
          <p>
            {items.length > 1
              ? t("{n} échantillons partent chez Mikado Pro, qui vous prévient quand ils sont prêts.", { n: items.length })
              : t("{n} échantillon part chez Mikado Pro, qui vous prévient quand il est prêt.", { n: items.length })}
          </p>
          <ul className="sample-basket-recap">
            {items.map((i) => (
              <li key={i.variantId}>
                {i.vendor} · {tidy(i.title)}
                {i.finish ? ` · ${i.finish}` : ""}
              </li>
            ))}
          </ul>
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
  basket: ReturnType<typeof useSampleBasket>;
  onClose: () => void;
}) {
  const { t } = useT();
  return (
    <Modal title={t("Échantillons à demander")} onClose={onClose} className="sample-basket-panel">
      <SampleBasketList basket={basket} />
      <p className="sample-basket-foot">
        <Link to="/app/echantillons">{t("Suivre mes demandes")}</Link>
      </p>
    </Modal>
  );
}
