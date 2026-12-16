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
  return (
    <>
      <div className="card-title">
        <h2>{t("Client")}</h2>
        <Button variant="link"
          type="button"
          disabled={disabled}
          onClick={s.client || !admin ? onEdit : onSearch}
        >
          {s.client ? t("Modifier") : admin ? t("Choisir un client") : t("Ajouter le client")}
        </Button>
      </div>
      {s.client ? (
        <>
          <strong>{s.client}</strong>
          {s.contact && s.contact !== s.client && <p>{s.contact}</p>}
          {s.email && <p className="muted">{s.email}</p>}
          {s.customerVat && <p className="muted">{tx("N° TVA : {customerVat}", { customerVat: s.customerVat })}</p>}
          <div className="address-summary">
            <h3>{t("Livraison")}</h3>
            <p className={line(s.shipping) ? undefined : "a-la-commande"}>
              {line(s.shipping) || t("Demandée au moment de la commande")}
            </p>
            <h3>{t("Facturation")}</h3>
            <p>
              {s.billingSame
                ? line(s.shipping)
                  ? t("Identique à la livraison")
                  : t("Avec l'adresse de livraison")
                : line(s.billing) || t("À compléter")}
            </p>
          </div>
        </>
      ) : (
        <>
          <p className="muted">
            {admin
              ? t("Client Shopify ou saisie directe.")
              : t("Coordonnées du client.")}
          </p>
          <Button variant="secondary" type="button" disabled={disabled} onClick={onEdit}>
            {t("Ajouter un nouveau client")}
          </Button>
        </>
      )}
    </>
  );
}
