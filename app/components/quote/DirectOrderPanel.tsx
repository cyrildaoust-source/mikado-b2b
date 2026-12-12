import { useState } from "react";
import { supplierLine, type Supplier } from "./DecisionPanel";
import { useFetcher } from "react-router";
import { money } from "../../domain/quote";
import { splitName } from "../../domain/person";
import { SALES_TERMS_URL } from "../../domain/legal";
import type { DirectOrderPreview } from "../../services/decision.server";
import { Optional } from "../Optional";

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
  const f = useFetcher<{ ok?: string; error?: string }>();
  const [open, setOpen] = useState(false);
  const busy = f.state !== "idle";
  const name = splitName(signerName);
  // Constat 28 : montant réellement payable, TVA comprise, au prorata du total.
  const depositGross = p.net ? Math.round((p.deposit.amount * p.gross) / p.net) : 0;
  return (
    <section
      className={`direct-order${open ? " is-open" : ""}`}
      aria-label="Commander directement"
    >
      <div className="direct-order-head">
        <strong>Commande directe</strong>
        <span className="muted">
          Vous commandez sans faire signer le client · {money(p.net)} HTVA au
          prix pro{p.deliveryPercent > 0 ? ", livraison comprise" : ""}
        </span>
      </div>
      {!open && (
        <div className="direct-order-actions">
          <button type="button" disabled={disabled} onClick={() => setOpen(true)}>
            Commander
          </button>
        </div>
      )}
      {open && (
        <f.Form method="post" className="direct-order-form">
          <input type="hidden" name="version" value={version} />
          <input type="hidden" name="seal" value={p.seal} />
          <p className="muted direct-order-lead">
            Mikado Pro reçoit la commande de la révision R{p.publishedNumber}{" "}
            telle qu’elle est composée et vous la facture au prix pro. Le lien
            client est retiré.
          </p>
          <p className="muted">{`Fournisseur : ${supplierLine(supplier)}`}</p>
          <p className="muted">
            {deliveryTo
              ? `Livraison : ${deliveryTo}`
              : "Livraison : adresse à compléter dans « Client et adresses » avant de commander."}
            {leadText ? ` · Délai estimé : ${leadText}` : ""}
          </p>
          <dl className="direct-order-sum">
            <div>
              <dt>
                Marchandise au prix pro
                {p.className && p.discount
                  ? ` · statut ${p.className}, −${p.discount} %`
                  : ""}
              </dt>
              <dd>{money(p.merchandisePro)}</dd>
            </div>
            {p.deliveryPercent > 0 && (
              <div>
                <dt>Livraison {p.deliveryPercent} %</dt>
                <dd>{money(p.delivery)}</dd>
              </div>
            )}
            <div>
              <dt>Total HTVA</dt>
              <dd>{money(p.net)}</dd>
            </div>
            <div className="muted">
              <dt>TVA</dt>
              <dd>{money(p.tax)}</dd>
            </div>
            <div className="direct-order-total">
              <dt>Total TVAC</dt>
              <dd>{money(p.gross)}</dd>
            </div>
            <div>
              <dt>Acompte à la commande · {p.deposit.percent} %</dt>
              <dd>
                {money(p.deposit.amount)} HTVA ·{" "}
                <strong>{money(depositGross)} TVAC à payer</strong>
              </dd>
            </div>
            <div className="muted">
              <dt>Solde · {100 - p.deposit.percent} %</dt>
              <dd>
                {money(p.net - p.deposit.amount)} HTVA ·{" "}
                {money(p.gross - depositGross)} TVAC
              </dd>
            </div>
          </dl>
          <div className="name-pair">
            <label>
              Prénom
              <input
                name="firstName"
                autoComplete="given-name"
                defaultValue={name.first}
                required
                maxLength={80}
              />
            </label>
            <label>
              Nom
              <input
                name="lastName"
                autoComplete="family-name"
                defaultValue={name.last}
                required
                maxLength={80}
              />
            </label>
          </div>
          <label className="direct-order-remark">
            <Optional>Remarque pour Mikado Pro</Optional>
            <textarea
              name="remark"
              rows={2}
              maxLength={2000}
              placeholder="Référence de chantier, date souhaitée…"
            />
          </label>
          <label className="decision-confirm">
            <input type="checkbox" name="terms" required />
            <span>
              J’accepte les{" "}
              <a href={SALES_TERMS_URL} target="_blank" rel="noreferrer">
                conditions générales de vente
              </a>{" "}
              de Mikado Deco.
            </span>
          </label>
          <label className="decision-confirm">
            <input type="checkbox" name="firm" required />
            <span>
              Cette commande est ferme : elle ne peut être ni annulée ni
              modifiée.
            </span>
          </label>
          <div className="decision-actions">
            <button className="primary" name="intent" value="order-direct" disabled={busy}>
              {busy ? "Envoi…" : "Confirmer la commande"}
            </button>
            <button
              type="button"
              className="text-button"
              disabled={busy}
              onClick={() => setOpen(false)}
            >
              Annuler
            </button>
          </div>
          {f.data?.error && (
            <p role="alert" className="error">
              {f.data.error}
            </p>
          )}
        </f.Form>
      )}
    </section>
  );
}
