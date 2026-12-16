import { useRef } from "react";
import type { FetcherWithComponents } from "react-router";
import { ConfirmFormDialog } from "../ui/ConfirmDialog";
import { supplierLine } from "./DecisionPanel";
import { money } from "../../domain/format";
import { splitName } from "../../domain/person";
import { SALES_TERMS_URL } from "../../domain/legal";
import { Optional } from "../Optional";
import { Champ, useVerification } from "../form/Champ";
import { OrderAddressFields } from "./OrderAddressFields";
import { useT } from "../../i18n/react";
import { Checkbox } from "~/components/ui/checkbox";
import { Input } from "~/components/ui/input";
import { Textarea } from "~/components/ui/textarea";
import type { DirectOrderProps, OrderResult } from "./DirectOrderPanel";

export function DirectOrderDialog({
  version,
  preview: p,
  signerName,
  supplier = null,
  deliveryTo = "",
  leadText = "",
  fetcher: f,
  onClose,
}: DirectOrderProps & {
  fetcher: FetcherWithComponents<OrderResult>;
  onClose: () => void;
}) {
  const { t, tx } = useT();
  const check = useVerification(f.data?.field, f.data?.error);
  const form = useRef<HTMLFormElement | null>(null);
  const busy = f.state !== "idle";
  const name = splitName(signerName);
  const depositGross = p.net ? Math.round((p.deposit.amount * p.gross) / p.net) : 0;

  return (
    <ConfirmFormDialog
      title={t("Commander la R{n} ?", { n: p.publishedNumber })}
      confirmLabel={t("Commander")}
      busy={busy}
      onClose={onClose}
      onConfirm={() => form.current?.requestSubmit()}
    >
      <f.Form
        method="post"
        className="direct-order-form"
        {...check.props}
        ref={(el) => {
          form.current = el;
          check.setForm(el);
        }}
      >
        <input type="hidden" name="intent" value="order-direct" />
        <input type="hidden" name="version" value={version} />
        <input type="hidden" name="seal" value={p.seal} />
        <p>
          {tx("La commande part chez Mikado Pro, qui facture {v1} TVAC à votre bureau. Le lien client se ferme.", { v1: money(p.gross) })}
        </p>
        <p className="muted">{t("Fournisseur : {v1}", { v1: supplierLine(supplier) })}</p>
        <p className="muted">
          {deliveryTo
            ? t("Livraison : {deliveryTo}", { deliveryTo })
            : p.needsAddress
              ? t("Livraison : adresse ci-dessous.")
              : t("Livraison : rien à livrer.")}
          {leadText ? t(" · Délai estimé : {leadText}", { leadText }) : ""}
        </p>
        {/* Le devis est parti sans adresse : elle se donne ici, au moment
            de commander (Cyril, 13/12/2026). */}
        {p.needsAddress && !deliveryTo && (
          <OrderAddressFields
            errors={check.erreurs}
            intro={t("Où livrer cette commande ?")}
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
            <Input
              name="firstName"
              autoComplete="given-name"
              defaultValue={name.first}
              required
              maxLength={80}
              data-requis={t("Indiquez votre prénom.")}
            />
          </Champ>
          <Champ label={t("Nom")} requis erreur={check.erreurs.lastName}>
            <Input
              name="lastName"
              autoComplete="family-name"
              defaultValue={name.last}
              required
              maxLength={80}
              data-requis={t("Indiquez votre nom.")}
            />
          </Champ>
        </div>
        <label>
          <Optional>{t("Remarque pour Mikado Pro")}</Optional>
          <Textarea
            name="remark"
            rows={2}
            maxLength={2000}
            placeholder={t("Référence de chantier, date souhaitée…")}
          />
        </label>
        <label className="decision-confirm">
          <Checkbox
            name="terms"
            required
            data-requis={t("Cochez cette case pour accepter les conditions générales de vente.")}
            aria-invalid={check.erreurs.terms ? true : undefined}
            aria-describedby={check.erreurs.terms ? "order-terms-error" : undefined}
          />
          <span>
            {tx("J’accepte les {lien} de Mikado Deco.", { lien: <a href={SALES_TERMS_URL} target="_blank" rel="noreferrer">
              {t("conditions générales de vente")}
            </a> })}
          </span>
        </label>
        {check.erreurs.terms && <p className="champ-erreur" id="order-terms-error">{check.erreurs.terms}</p>}
        <label className="decision-confirm">
          <Checkbox
            name="firm"
            required
            data-requis={t("Cochez cette case pour confirmer que la commande est ferme.")}
            aria-invalid={check.erreurs.firm ? true : undefined}
            aria-describedby={check.erreurs.firm ? "order-firm-error" : undefined}
          />
          <span>
            {t("Cette commande est ferme : elle ne peut être ni annulée ni modifiée.")}
          </span>
        </label>
        {check.erreurs.firm && <p className="champ-erreur" id="order-firm-error">{check.erreurs.firm}</p>}
        {f.data?.error && !f.data.field && (
          <p role="alert" className="error">
            {t(f.data.error, f.data.vars)}
          </p>
        )}
      </f.Form>
    </ConfirmFormDialog>
  );
}
