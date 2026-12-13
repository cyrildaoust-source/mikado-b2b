import {
  deliveryWindow,
  type DeliveryEstimate,
} from "../../domain/lead-time";
import { useT } from "../../i18n/react";
import { screenLangNow, translate, translateLead } from "../../i18n/core";

const tr = (src: string, vars?: Record<string, string | number>) =>
  translate(screenLangNow(), src, vars);

/**
 * Livraison estimée d'un devis (Cyril, 11/12/2026) : le délai le plus long
 * des produits retenus, compté depuis aujourd'hui. Le délai habituel d'une
 * marque sert de secours et l'estimation le dit. Pour le client, sans le nom
 * des marques.
 */
export function deliveryText(d: DeliveryEstimate) {
  return d.kind === "onRequest" ? tr("à confirmer") : deliveryWindow(d.from, d.to, screenLangNow());
}

export function deliveryDetail(d: DeliveryEstimate, forClient = false) {
  const missing =
    d.missing > 0
      ? " " + (d.missing === 1
          ? tr("Un produit n'a pas encore de délai connu.")
          : tr("{n} produits n'ont pas encore de délai connu.", { n: d.missing }))
      : "";
  if (forClient && d.missing > 0)
    return d.kind === "onRequest"
      ? "Un délai est fixé sur demande par le fabricant et d'autres restent à confirmer : la date sera confirmée à la commande."
      : "Estimation pour une commande passée aujourd'hui, sans engagement : certains délais restent à confirmer, la date est confirmée à la commande.";
  if (d.kind === "onRequest")
    return forClient
      ? "Un produit a un délai fixé sur demande par son fabricant : la date sera confirmée à la commande."
      : tr("{vendor} donne son délai sur demande : demandez-le avant de commander.", { vendor: d.vendor }) + missing;
  if (forClient)
    return "Estimation pour une commande passée aujourd'hui, sans engagement : la date est confirmée à la commande.";
  const source = d.estimated
    ? tr("délai habituel de la marque, estimation")
    : tr("délai publié par la marque");
  return (
    tr(
      "Commande passée aujourd'hui, produit le plus long : {vendor}, {text} ({source}), plus l'acompte et la livraison chez le client ; jours fériés et fermeture de fin d'année comptés. Votre client voit un délai en semaines, pas cette date.",
      { vendor: d.vendor, text: translateLead(screenLangNow(), d.text), source },
    ) + missing
  );
}

export function DeliveryEstimateNote({ delivery }: { delivery: DeliveryEstimate | null }) {
  const { t, tx } = useT();
  if (!delivery) return null;
  return (
    <div className="delivery-estimate" role="status">
      <span className="field-label">
        {tx("Livraison estimée{v1}", { v1: delivery.kind === "dates" && delivery.anyEstimated && (
          <span className="delivery-estimate-tag">{t("estimation")}</span>
        ) })}
      </span>
      <strong>{deliveryText(delivery)}</strong>
      <small className="muted">{deliveryDetail(delivery)}</small>
    </div>
  );
}
