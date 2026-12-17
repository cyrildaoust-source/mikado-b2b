import type { QuoteState } from "../../domain/quote";
import { useT } from "../../i18n/react";
import { Button } from "~/components/ui/button";

const line = (a: QuoteState["shipping"]) =>
  [a.address1, a.address2, [a.zip, a.city].filter(Boolean).join(" ")]
    .filter(Boolean)
    .join(", ");

export function CustomerCard({
  state: s,
  onEdit,
  onSearch,
  disabled = false,
  admin = false,
}: {
  state: QuoteState;
  disabled?: boolean;
  admin?: boolean;
  onEdit: () => void;
  onSearch: () => void;
}) {
  const { t, tx } = useT();
  const shipping = line(s.shipping);
  return (
    <>
      <div className="card-title">
        <h3 className="text-base font-semibold">{t("Client")}</h3>
        <Button variant="link"
          type="button"
          aria-haspopup="dialog"
          disabled={disabled}
          onClick={s.client || !admin ? onEdit : onSearch}
        >
          {s.client ? t("Modifier le client") : admin ? t("Choisir un client") : t("Ajouter le client")}
        </Button>
      </div>
      {s.client ? (
        <>
          <strong>{s.client}</strong>
          {s.contact && s.contact !== s.client && <p>{s.contact}</p>}
          {s.email && <p className="muted">{s.email}</p>}
          {s.customerVat && <p className="muted">{tx("N° TVA : {customerVat}", { customerVat: s.customerVat })}</p>}
          <dl className="address-summary">
            <dt>{t("Livraison")}</dt>
            <dd className={shipping ? undefined : "a-la-commande"}>
              {shipping || t("Demandée au moment de la commande")}
            </dd>
            <dt>{t("Facturation")}</dt>
            <dd>
              {s.billingSame
                ? shipping
                  ? t("Identique à la livraison")
                  : t("Avec l'adresse de livraison")
                : line(s.billing) || t("À compléter")}
            </dd>
          </dl>
        </>
      ) : (
        <>
          <p className="muted">
            {admin
              ? t("Client Shopify ou saisie directe.")
              : t("Coordonnées du client.")}
          </p>
          {admin && (
            <Button variant="secondary" type="button" disabled={disabled} onClick={onEdit}>
              {t("Ajouter un nouveau client")}
            </Button>
          )}
        </>
      )}
    </>
  );
}
