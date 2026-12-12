import { useFetcher } from "react-router";
import { money } from "../../domain/quote";
import { usePresentation } from "../ProPrice";
import type {
  CurrentDecision,
  SignPreview,
} from "../../services/decision.server";
import { splitName } from "../../domain/person";

export type Supplier = {
  legalName: string;
  companyNumber: string;
  vat: string;
};
/** « MIKADO M-O-A SRL (Mikado Deco), BCE … » : qui facture l'achat au prix pro. */
export const supplierLine = (s: Supplier | null) =>
  s
    ? `${s.legalName} (Mikado Deco) · ${s.vat ? `TVA ${s.vat}` : `BCE ${s.companyNumber}`}`
    : "Mikado Deco";

const when = (iso: string) =>
  new Date(iso).toLocaleString("fr-BE", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "Europe/Brussels",
  });

/**
 * Réponse du client sur la proposition en ligne. L'architecte contresigne
 * (nom, date et heure) dans les 48 h, ou rouvre le devis pour le réviser.
 */
export function DecisionPanel({
  decision: d,
  signPreview = null,
  supplier = null,
  signerName,
  canSign,
}: {
  decision: CurrentDecision;
  signPreview?: SignPreview | null;
  supplier?: Supplier | null;
  signerName: string;
  canSign: boolean;
}) {
  const f = useFetcher<{ ok?: string; error?: string }>();
  const busy = f.state !== "idle";
  // Constat 13 : devant le client, aucun montant au prix pro.
  const presenting = usePresentation();
  // Le bouton déclenché dit ce qui se passe ; prénom, nom et case restent
  // remplis si la requête échoue, pour réessayer tel quel.
  const pending = busy ? String(f.formData?.get("intent") ?? "") : "";
  return (
    <section
      className={`decision-panel${d.late ? " is-late" : ""}`}
      aria-label={d.direct ? "Commande directe" : "Réponse du client"}
    >
      <div className="decision-head">
        <strong>
          {d.direct
            ? `Commandé par ${d.clientName}${d.billedNet !== null && !presenting ? ` · ${money(d.billedNet)} HTVA au prix pro` : ""}`
            : `Accepté par ${d.clientName} · ${money(d.gross)} TVAC`}
        </strong>
        <span className="muted">
          {d.direct ? "Commande directe, sans signature du client, le " : "Le "}
          {when(d.acceptedAt)}
        </span>
      </div>
      {(d.termsAccepted || d.firmOrder) && (
        <p className="muted decision-consents">
          {[
            d.termsAccepted && "Conditions générales de vente acceptées",
            d.firmOrder && "commande ferme confirmée",
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      )}
      {d.remark && (
        <blockquote className="decision-remark">{d.remark}</blockquote>
      )}
      {/* Constat 32 : la vente finale, distincte de l'offre initiale. */}
      {d.lines.length > 0 && (
        <details className="decision-lines" open={d.status === "accepted"}>
          <summary>
            {d.direct
              ? "Sélection commandée"
              : "Vente finale acceptée par le client"}
            {` · ${money(d.net)} HTVA`}
          </summary>
          <table>
            <tbody>
              {d.lines.map((l, i) => (
                <tr key={i}>
                  <td>{l.section}</td>
                  <td>
                    {l.qty > 1 ? `${l.qty} × ` : ""}
                    {l.name}
                    {l.sku && <span className="muted">{` · ${l.sku}`}</span>}
                  </td>
                  <td className="num">{money(l.net)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted">
            Ce sont les lignes retenues par le client. L’offre initiale du
            devis, plus bas, reste celle envoyée avant son choix.
          </p>
        </details>
      )}
      {d.status === "accepted" &&
        signPreview?.kind === "architect" &&
        !presenting && (
          <div className="decision-cost">
            <strong>Achat chez Mikado Deco au prix pro</strong>
            <span className="muted">{`Fournisseur : ${supplierLine(supplier)}`}</span>
            <p>
              {`${money(signPreview.net)} HTVA`}
              {` · TVA ${money(signPreview.tax)} · ${money(signPreview.gross)} TVAC`}
            </p>
            <p className="muted">
              {`Marchandise ${money(signPreview.merchandisePro)}`}
              {signPreview.delivery > 0 &&
                ` · livraison ${money(signPreview.delivery)}`}
              {` · acompte de ${signPreview.deposit.percent} % : ${money(signPreview.deposit.amount)} HTVA, soit ${money(signPreview.net > 0 ? Math.round((signPreview.deposit.amount * signPreview.gross) / signPreview.net * 100) / 100 : signPreview.deposit.amount)} TVAC à virer`}
            </p>
            <p className="muted">
              Montant facturé à votre bureau si vous contresignez maintenant.
              S’il change avant votre clic, la contresignature est refusée.
            </p>
          </div>
        )}
      {d.status === "accepted" && (
        <>
          <p className={d.late ? "notice" : "muted"}>
            {d.late
              ? `L’objectif de réponse de 48 h est dépassé depuis le ${when(d.deadline)}. La contresignature reste possible ; rien n’est facturé avant.`
              : `Objectif : contresigner avant le ${when(d.deadline)} (48 h, rappel interne, sans lien avec la validité du devis). Si une révision est nécessaire, rouvrez le devis : le client recevra une nouvelle proposition.`}
          </p>
          {canSign ? (
            <f.Form method="post" className="decision-sign">
              <input
                type="hidden"
                name="seal"
                value={signPreview?.seal ?? ""}
              />
              <div className="name-pair">
                <label>
                  Prénom
                  <input
                    name="firstName"
                    autoComplete="given-name"
                    defaultValue={splitName(signerName).first}
                    required
                    maxLength={60}
                  />
                </label>
                <label>
                  Nom
                  <input
                    name="lastName"
                    autoComplete="family-name"
                    defaultValue={splitName(signerName).last}
                    required
                    maxLength={60}
                  />
                </label>
              </div>
              <label className="decision-confirm">
                <input type="checkbox" name="confirm" required />
                <span>
                  Je confirme la commande telle qu’acceptée par mon client et la
                  transmets à Mikado Deco pour facturation.
                </span>
              </label>
              <div className="decision-actions">
                <button
                  className="primary"
                  name="intent"
                  value="sign"
                  disabled={busy}
                  aria-busy={pending === "sign" || undefined}
                >
                  {pending === "sign"
                    ? "Contresignature en cours…"
                    : "Contresigner"}
                </button>
                <button
                  className="text-button"
                  name="intent"
                  value="reopen"
                  formNoValidate
                  disabled={busy}
                  aria-busy={pending === "reopen" || undefined}
                >
                  {pending === "reopen"
                    ? "Réouverture du devis…"
                    : "Rouvrir pour réviser"}
                </button>
              </div>
            </f.Form>
          ) : (
            <p className="muted">
              En attente de la contresignature de l’architecte.
            </p>
          )}
        </>
      )}
      {d.status === "signed" && d.direct && (
        <p className="success">Transmis à Mikado Deco pour facturation.</p>
      )}
      {d.status === "signed" && !d.direct && (
        <p className="success">
          Contresigné par {d.architectName} le {when(d.architectSignedAt!)}.
          Transmis à Mikado Deco pour facturation.
        </p>
      )}
      {d.status === "invoiced" && (
        <div className="decision-invoice">
          <p className={d.paidAt ? "success" : undefined}>
            {d.paidAt ? (
              <strong>Payé le {when(d.paidAt)}.</strong>
            ) : (
              <strong>Facturé, en attente de paiement.</strong>
            )}{" "}
            Facture {d.invoiceNumber ?? "sans numéro comptable"} émise par
            Mikado Deco le {when(d.invoicedAt!)}
            {d.dueDate &&
              !d.paidAt &&
              `, échéance le ${new Date(d.dueDate).toLocaleDateString("fr-BE", { timeZone: "Europe/Brussels" })}`}
            .
          </p>
          {d.balance && !presenting && (
            <dl className="invoice-steps">
              <div>
                <dt>Facturé</dt>
                <dd>{money(d.balance.net)} HTVA</dd>
              </div>
              {d.balance.creditNotes > 0 && (
                <div>
                  <dt>Avoirs sur la marchandise</dt>
                  <dd>−{money(d.balance.creditNotes)}</dd>
                </div>
              )}
              {d.balance.referral > 0 && (
                <div>
                  <dt>Crédit parrainage déduit</dt>
                  <dd>−{money(d.balance.referral)}</dd>
                </div>
              )}
              <div>
                <dt>{d.paidAt ? "Solde, réglé" : "Solde à payer"}</dt>
                <dd>{money(d.balance.due)} HTVA</dd>
              </div>
            </dl>
          )}
        </div>
      )}
      {!busy && f.data?.error && (
        <p role="alert" className="error">
          {f.data.error}
        </p>
      )}
    </section>
  );
}
