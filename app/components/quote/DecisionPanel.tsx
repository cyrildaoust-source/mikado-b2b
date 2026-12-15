import { dateFiche, formatDate } from "~/lib/dates";
import { screenIntl } from "../../i18n/core";
import { useFetcher } from "react-router";
import { money } from "../../domain/format";
import { usePresentation } from "../ProPrice";
import type {
  CurrentDecision,
  SignPreview,
} from "../../services/decision.server";
import { splitName } from "../../domain/person";
import { acceptedVersusCurrent, type Montants } from "../../domain/fiche-devis";
import { useT } from "../../i18n/react";
import { Input } from "~/components/ui/input";
import { Button } from "~/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "~/components/ui/collapsible";
import { ChevronRightIcon } from "lucide-react";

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

// Fiche : la date seule (relecture 2, défaut 12) ; l'heure reste au journal.
const when = (iso: string) => formatDate(iso, "fiche");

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
  drift = false,
  current = null,
}: {
  /** Montants du devis tel qu'il est maintenant, comparés au figé (défaut 2). */
  current?: Montants | null;
  /** Le devis a changé après l'envoi de la révision acceptée (offer-drift.ts). */
  drift?: boolean;
  decision: CurrentDecision;
  signPreview?: SignPreview | null;
  supplier?: Supplier | null;
  signerName: string;
  canSign: boolean;
}) {
  const { t, tx } = useT();
  const f = useFetcher<{ ok?: string; error?: string }>();
  const busy = f.state !== "idle";
  // Constat 13 : devant le client, aucun montant au prix pro.
  const presenting = usePresentation();
  // Le bouton déclenché dit ce qui se passe ; prénom, nom et case restent
  // remplis si la requête échoue, pour réessayer tel quel.
  const pending = busy ? String(f.formData?.get("intent") ?? "") : "";
  // Devis changé depuis l'acceptation : les deux montants, nommés.
  const versions = current
    ? acceptedVersusCurrent({ net: d.net, gross: d.gross }, current)
    : null;
  const htva = versions && versions.accepted.net !== versions.current.net;
  return (
    <section
      className={`decision-panel${d.late ? " is-late" : ""}`}
      aria-label={d.direct ? t("Commande directe") : t("Réponse du client")}
    >
      <div className="decision-head">
        <strong>
          {d.direct
            ? tx("Commandé par {clientName}{v2}", { clientName: d.clientName, v2: d.billedNet !== null && !presenting ? <span className="tabular-nums">{` · ${money(d.billedNet)} HTVA au prix pro`}</span> : "" })
            : // Montant en chiffres de largeur fixe, comme les tableaux (relecture 6, défaut 7).
              tx("Accepté par {clientName} · {v2} TVAC", { clientName: d.clientName, v2: <span className="tabular-nums">{money(d.gross)}</span> })}
        </strong>
        <span className="muted">
          {d.direct ? t("Commande directe, sans signature client, le") : t("Le ")}
          {when(d.acceptedAt)}
        </span>
      </div>
      {versions && (
        <p className="decision-versions tabular-nums">
          {htva
            ? t("Version acceptée : {v1} HTVA · Version actuelle : {v2} HTVA", {
                v1: money(versions.accepted.net),
                v2: money(versions.current.net),
              })
            : t("Version acceptée : {v1} TVAC · Version actuelle : {v2} TVAC", {
                v1: money(versions.accepted.gross),
                v2: money(versions.current.gross),
              })}
        </p>
      )}
      {(d.termsAccepted || d.firmOrder) && (
        <p className="muted decision-consents">
          {[
            d.termsAccepted && t("CGV acceptées"),
            d.firmOrder && t("commande ferme"),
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
        <Collapsible className="decision-lines">
          {/* Relecture 3, défaut 9 : un titre sans rien dessous. C'est un
              volet replié ; il se lit comme tel, chevron et nombre de lignes. */}
          <CollapsibleTrigger asChild>
            <Button
              type="button"
              variant="link"
              className="h-auto min-h-6 w-fit gap-1 p-0 has-[>svg]:px-0 text-sm text-muted-foreground [&[data-state=open]>svg]:rotate-90"
            >
              <ChevronRightIcon className="size-3.5 transition-transform" aria-hidden="true" />
              {d.direct
                ? t("Sélection commandée · {count}", { count: d.lines.length })
                : t("Lignes retenues · {count}", { count: d.lines.length })}
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent>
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
                  <td className="num tabular-nums">{money(l.net)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {drift && (
            <p className="muted">
              {t("Le devis plus bas a changé depuis l’envoi : le client n’a pas reçu ces modifications.")}
            </p>
          )}
          </CollapsibleContent>
        </Collapsible>
      )}
      {d.status === "accepted" &&
        signPreview?.kind === "architect" &&
        !presenting && (
          <div className="decision-cost tabular-nums">
            <strong>{t("Achat chez Mikado Deco au prix pro")}</strong>
            <span className="muted">{t("Fournisseur : {v1}", { v1: supplierLine(supplier) })}</span>
            <p>
              {t("{v1} HTVA", { v1: money(signPreview.net) })}
              {t(" · TVA {v1} · {v2} TVAC", { v1: money(signPreview.tax), v2: money(signPreview.gross) })}
            </p>
            <p className="muted">
              {t("Marchandise {v1}", { v1: money(signPreview.merchandisePro) })}
              {signPreview.delivery > 0 &&
                t(" · livraison {v1}", { v1: money(signPreview.delivery) })}
              {t(" · acompte de {percent} % : {v2} HTVA, soit {v3} TVAC à virer", { percent: signPreview.deposit.percent, v2: money(signPreview.deposit.amount), v3: money(signPreview.net > 0 ? Math.round((signPreview.deposit.amount * signPreview.gross) / signPreview.net * 100) / 100 : signPreview.deposit.amount) })}
            </p>
            <p className="muted">
              {t("Montant facturé à votre bureau à la contresignature.")}
            </p>
          </div>
        )}
      {d.status === "accepted" && (
        <>
          <p
            className={d.late ? "notice" : "muted"}
            title={
              d.late
                ? t("La contresignature reste possible ; rien n’est facturé avant.")
                : t("48 h, rappel interne, sans lien avec la validité du devis. Pour réviser, rouvrez le devis.")
            }
          >
            {d.late
              ? t("Contresignature en retard depuis le {v1}.", { v1: when(d.deadline) })
              : t("À contresigner avant le {v1}.", { v1: when(d.deadline) })}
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
                  {t("Prénom")}
                  <Input
                    name="firstName"
                    autoComplete="given-name"
                    defaultValue={splitName(signerName).first}
                    required
                    maxLength={60}
                  />
                </label>
                <label>
                  {t("Nom")}
                  <Input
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
                  {t("Je confirme la commande telle qu’acceptée par mon client et la transmets à Mikado Deco pour facturation.")}
                </span>
              </label>
              <div className="decision-actions">
                <Button
                  name="intent"
                  value="sign"
                  disabled={busy}
                  aria-busy={pending === "sign" || undefined}
                >
                  {pending === "sign"
                    ? t("Contresignature en cours…")
                    : t("Contresigner")}
                </Button>
                <Button variant="link"
                  name="intent"
                  value="reopen"
                  formNoValidate
                  disabled={busy}
                  aria-busy={pending === "reopen" || undefined}
                >
                  {pending === "reopen"
                    ? t("Réouverture du devis…")
                    : t("Rouvrir pour réviser")}
                </Button>
              </div>
            </f.Form>
          ) : null}
        </>
      )}
      {d.status === "signed" && d.direct && (
        <p className="success">{t("Transmis à Mikado Deco pour facturation.")}</p>
      )}
      {d.status === "signed" && !d.direct && (
        <p className="success">
          {tx("Contresigné par {architectName} le {v1}, transmis pour facturation.", { architectName: d.architectName, v1: when(d.architectSignedAt!) })}
        </p>
      )}
      {d.status === "invoiced" && (
        <div className="decision-invoice">
          <p className={d.paidAt ? "success" : undefined}>
            {tx("{v1} Facture {v2} émise par Mikado Deco le {v3}{v4}.", { v1: d.paidAt ? (
              <strong>{tx("Payé le {v1}.", { v1: when(d.paidAt) })}</strong>
            ) : (
              <strong>{t("Facturé, en attente de paiement.")}</strong>
            ), v2: d.invoiceNumber ?? t("sans numéro comptable"), v3: when(d.invoicedAt!), v4: d.dueDate &&
              !d.paidAt &&
              t(", échéance le {v1}", { v1: dateFiche(d.dueDate) }) })}
          </p>
          {d.balance && !presenting && (
            <dl className="invoice-steps tabular-nums">
              <div>
                <dt>{t("Facturé")}</dt>
                <dd>{tx("{v1} HTVA", { v1: money(d.balance.net) })}</dd>
              </div>
              {d.balance.creditNotes > 0 && (
                <div>
                  <dt>{t("Avoirs sur la marchandise")}</dt>
                  <dd>−{money(d.balance.creditNotes)}</dd>
                </div>
              )}
              {d.balance.referral > 0 && (
                <div>
                  <dt>{t("Crédit parrainage déduit")}</dt>
                  <dd>−{money(d.balance.referral)}</dd>
                </div>
              )}
              <div>
                <dt>{d.paidAt ? t("Solde, réglé") : t("Solde à payer")}</dt>
                <dd>{tx("{v1} HTVA", { v1: money(d.balance.due) })}</dd>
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
