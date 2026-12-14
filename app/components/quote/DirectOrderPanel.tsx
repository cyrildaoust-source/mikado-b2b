import { useState } from "react";
import { supplierLine, type Supplier } from "./DecisionPanel";
import { useFetcher } from "react-router";
import { money } from "../../domain/format";
import { splitName } from "../../domain/person";
import { SALES_TERMS_URL } from "../../domain/legal";
import type { DirectOrderPreview } from "../../services/decision.server";
import { Optional } from "../Optional";
import { Champ, useVerification } from "../form/Champ";
import { OrderAddressFields } from "./OrderAddressFields";
import { useT } from "../../i18n/react";

/**
 * Commande directe (Cyril, 03/12/2026) : l'architecte commande lui-même la
 * révision prête, sans faire signer son client. Fermé, le bloc tient sur une
 * ligne à côté du lien client ; ouvert, il montre ce que Mikado Deco
 * facturera au prix pro, puis prénom, nom et les deux cases du client.
 */
export function DirectOrderPanel({
  version,
  preview: p,
  signerName,
  disabled,
  supplier = null,
  deliveryTo = "",
  leadText = "",
}: {
  /** Adresse de livraison du devis, sur une ligne ; vide si à retirer. */
  deliveryTo?: string;
  /** Délai estimé, le même texte que celui du client. */
  leadText?: string;
  version: number;
  preview: DirectOrderPreview;
  supplier?: Supplier | null;
  signerName: string;
  disabled?: boolean;
}) {
  const { t, tx } = useT();
  const f = useFetcher<{ ok?: string; error?: string; field?: string }>();
  const check = useVerification(
    f.data?.error && f.data.field ? { error: f.data.error, field: f.data.field } : null,
  );
  const [open, setOpen] = useState(false);
  const busy = f.state !== "idle";
  const name = splitName(signerName);
  // Constat 28 : montant réellement payable, TVA comprise, au prorata du total.
  const depositGross = p.net ? Math.round((p.deposit.amount * p.gross) / p.net) : 0;
  return (
    <section
      className={`direct-order${open ? " is-open" : ""}`}
      aria-label={t("Commander directement")}
    >
      <div className="direct-order-head">
        <strong>{t("Commande directe")}</strong>
        <span className="muted">
          {tx("Vous commandez sans faire signer le client · {v1} HTVA au prix pro{v2}", { v1: money(p.net), v2: p.deliveryPercent > 0 ? t(", livraison comprise") : "" })}
        </span>
      </div>
      {!open && (
        <div className="direct-order-actions">
          <button type="button" disabled={disabled} onClick={() => setOpen(true)}>
            {t("Commander")}
          </button>
        </div>
      )}
      {open && (
        <f.Form method="post" className="direct-order-form" {...check.props}>
          <input type="hidden" name="version" value={version} />
          <input type="hidden" name="seal" value={p.seal} />
          <p className="muted direct-order-lead">
            {tx("Mikado Pro reçoit la commande de la révision R{publishedNumber} telle qu’elle est composée et vous la facture au prix pro. Le lien client est retiré.", { publishedNumber: p.publishedNumber })}
          </p>
          <p className="muted">{t("Fournisseur : {v1}", { v1: supplierLine(supplier) })}</p>
          <p className="muted">
            {deliveryTo
              ? t("Livraison : {deliveryTo}", { deliveryTo })
              : p.needsAddress
                ? t("Livraison : adresse à indiquer ci-dessous.")
                : t("Livraison : rien à livrer.")}
            {leadText ? t(" · Délai estimé : {leadText}", { leadText }) : ""}
          </p>
          {/* Le devis est parti sans adresse : elle se donne ici, au moment
              de commander (Cyril, 13/12/2026). */}
          {p.needsAddress && !deliveryTo && (
            <OrderAddressFields
              errors={check.erreurs}
              intro={t("Le devis a été préparé sans adresse. Indiquez où livrer cette commande ; le devis lui-même ne change pas.")}
            />
          )}
          <dl className="direct-order-sum">
            <div>
              <dt>
                {tx("Marchandise au prix pro{v1}", { v1: p.className && p.discount
                  ? t(" · statut {className}, −{discount} %", { className: p.className, discount: p.discount })
                  : "" })}
              </dt>
              <dd>{money(p.merchandisePro)}</dd>
            </div>
            {p.deliveryPercent > 0 && (
              <div>
                <dt>{tx("Livraison {deliveryPercent} %", { deliveryPercent: p.deliveryPercent })}</dt>
                <dd>{money(p.delivery)}</dd>
              </div>
            )}
            <div>
              <dt>{t("Total HTVA")}</dt>
              <dd>{money(p.net)}</dd>
            </div>
            <div className="muted">
              <dt>{t("TVA")}</dt>
              <dd>{money(p.tax)}</dd>
            </div>
            <div className="direct-order-total">
              <dt>{t("Total TVAC")}</dt>
              <dd>{money(p.gross)}</dd>
            </div>
            <div>
              <dt>{tx("Acompte à la commande · {percent} %", { percent: p.deposit.percent })}</dt>
              <dd>
                {tx("{v1} HTVA · {gras}", { v1: money(p.deposit.amount), gras: <strong>{tx("{v1} TVAC à payer", { v1: money(depositGross) })}</strong> })}
              </dd>
            </div>
            <div className="muted">
              <dt>{tx("Solde · {v1} %", { v1: 100 - p.deposit.percent })}</dt>
              <dd>
                {tx("{v1} HTVA · {v2} TVAC", { v1: money(p.net - p.deposit.amount), v2: money(p.gross - depositGross) })}
              </dd>
            </div>
          </dl>
          <div className="name-pair">
            <Champ label={t("Prénom")} requis erreur={check.erreurs.firstName}>
              <input
                name="firstName"
                autoComplete="given-name"
                defaultValue={name.first}
                required
                maxLength={80}
                data-requis={t("Indiquez votre prénom.")}
              />
            </Champ>
            <Champ label={t("Nom")} requis erreur={check.erreurs.lastName}>
              <input
                name="lastName"
                autoComplete="family-name"
                defaultValue={name.last}
                required
                maxLength={80}
                data-requis={t("Indiquez votre nom.")}
              />
            </Champ>
          </div>
          <label className="direct-order-remark">
            <Optional>{t("Remarque pour Mikado Pro")}</Optional>
            <textarea
              name="remark"
              rows={2}
              maxLength={2000}
              placeholder={t("Référence de chantier, date souhaitée…")}
            />
          </label>
          <label className="decision-confirm">
            <input
              type="checkbox"
              name="terms"
              required
              data-requis={t("Cochez cette case pour accepter les conditions générales de vente.")}
              aria-invalid={check.erreurs.terms ? true : undefined}
            />
            <span>
              {tx("J’accepte les {lien} de Mikado Deco.", { lien: <a href={SALES_TERMS_URL} target="_blank" rel="noreferrer">
                {t("conditions générales de vente")}
              </a> })}
            </span>
          </label>
          {check.erreurs.terms && <p className="champ-erreur">{check.erreurs.terms}</p>}
          <label className="decision-confirm">
            <input
              type="checkbox"
              name="firm"
              required
              data-requis={t("Cochez cette case pour confirmer que la commande est ferme.")}
              aria-invalid={check.erreurs.firm ? true : undefined}
            />
            <span>
              {t("Cette commande est ferme : elle ne peut être ni annulée ni modifiée.")}
            </span>
          </label>
          {check.erreurs.firm && <p className="champ-erreur">{check.erreurs.firm}</p>}
          <div className="decision-actions">
            <button className="primary" name="intent" value="order-direct" disabled={busy}>
              {busy ? t("Envoi…") : t("Confirmer la commande")}
            </button>
            <button
              type="button"
              className="text-button"
              disabled={busy}
              onClick={() => setOpen(false)}
            >
              {t("Annuler")}
            </button>
          </div>
          {f.data?.error && !f.data.field && (
            <p role="alert" className="error">
              {f.data.error}
            </p>
          )}
        </f.Form>
      )}
    </section>
  );
}
