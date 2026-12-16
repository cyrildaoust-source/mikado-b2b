import { Disclosure } from "../Disclosure";
import type { Vars } from "../../i18n/core";
import { useEffect, useRef, useState } from "react";
import { screenDay, INTL, type Lang } from "../../i18n/core";
import { useFetcher } from "react-router";
import { ConfirmDialog, ConfirmFormDialog } from "../ui/ConfirmDialog";
import { DropdownMenuItem } from "../ui/dropdown-menu";
import { RowMenu } from "../ui/RowMenu";
import { money } from "../../domain/format";
import type {
  CurrentDecision,
  SignPreview,
} from "../../services/decision.server";
import { splitName } from "../../domain/person";
import { useT } from "../../i18n/react";
import { Checkbox } from "~/components/ui/checkbox";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";

export type Supplier = {
  legalName: string;
  companyNumber: string;
  vat: string;
};
export const supplierLine = (s: Supplier | null) =>
  s
    ? `${s.legalName} (Mikado Deco) · ${s.vat ? `TVA ${s.vat}` : `BCE ${s.companyNumber}`}`
    : "Mikado Deco";

const when = (lang: Lang, iso: string) =>
  new Date(iso).toLocaleString(INTL[lang], {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "Europe/Brussels",
  });

/**
 * Réponse du client sur la proposition en ligne. L'architecte contresigne
 * (nom, date et heure) dans les 48 h, ou rouvre le devis pour le réviser,
 * chaque fois depuis une fenêtre de confirmation.
 */
export function DecisionPanel({
  decision: d,
  signPreview = null,
  supplier = null,
  signerName,
  canSign,
  drift = false,
}: {
  drift?: boolean;
  decision: CurrentDecision;
  signPreview?: SignPreview | null;
  supplier?: Supplier | null;
  signerName: string;
  canSign: boolean;
}) {
  const { t, tx, lang } = useT();
  const f = useFetcher<{ ok?: string; error?: string; vars?: Vars }>();
  const busy = f.state !== "idle";
  const pending = busy ? String(f.formData?.get("intent") ?? "") : "";
  // Constat 1 (15/12/2026) : contresigner et rouvrir passent par une fenêtre
  // qui dit ce qui part et à qui.
  const [ask, setAsk] = useState<"sign" | "reopen" | null>(null);
  // La fenêtre ne se ferme qu'une fois le geste accepté : refusé, il garde
  // prénom, nom et case cochée (relecture du 15/12/2026).
  useEffect(() => {
    if (f.state === "idle" && f.data?.ok) setAsk(null);
  }, [f.state, f.data]);
  const failure = !busy && f.data?.error ? t(f.data.error, f.data.vars) : "";
  const signForm = useRef<HTMLFormElement>(null);
  return (
    <section
      className={`decision-panel${d.late ? " is-late" : ""}`}
      aria-label={d.direct ? t("Commande directe") : t("Réponse du client")}
    >
      <div className="decision-head">
        <strong>
          {d.direct
            ? t("Commandé par {clientName}{v2}", { clientName: d.clientName, v2: d.billedNet !== null ? ` · ${money(d.billedNet)} HTVA au prix pro` : "" })
            : t("Accepté par {clientName} · {v2} TVAC", { clientName: d.clientName, v2: money(d.gross) })}
        </strong>
        <span className="muted">
          {d.direct ? t("Commande directe, sans signature client, le") : t("Le ")}
          {when(lang, d.acceptedAt)}
        </span>
      </div>
      {(d.termsAccepted || d.firmOrder) && (
        <p className="muted">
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
      {d.lines.length > 0 && (
        <Disclosure
          className="decision-lines"
          defaultOpen={d.status === "accepted"}
          title={<>
            {d.direct ? t("Sélection commandée") : t("Vente finale acceptée par le client")}
            {t(" · {v1} HTVA", { v1: money(d.net) })}
          </>}
        >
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
            {drift
              ? t("Les lignes retenues par le client. Vos modifications après l’envoi, plus bas, ne lui sont pas parvenues.")
              : t("Les lignes retenues par le client. Plus bas, l’offre envoyée avant son choix.")}
          </p>
        </Disclosure>
      )}
      {d.status === "accepted" && signPreview?.kind === "architect" && (
          <div className="decision-cost">
            <strong>{t("Achat chez Mikado Pro au prix pro")}</strong>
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
          <p className={d.late ? "notice" : "muted"}>
            {d.late
              ? t("Objectif de 48 h dépassé depuis le {v1}. Rien n’est facturé avant la contresignature.", { v1: when(lang, d.deadline) })
              : t("Objectif : contresigner avant le {v1}.", { v1: when(lang, d.deadline) })}
          </p>
          {canSign ? (
            <div className="decision-actions">
              <Button
                type="button"
                disabled={busy}
                aria-busy={pending === "sign" || undefined}
                onClick={() => setAsk("sign")}
              >
                {pending === "sign" ? t("Contresignature en cours…") : t("Contresigner")}
              </Button>
              {/* Constat 1 (15/12/2026) : « Rouvrir » annule l'accord du
                  client ; il quitte la rangée de « Contresigner ». */}
              <RowMenu label={t("Autres actions sur l’accord")}>
                <DropdownMenuItem disabled={busy} onSelect={() => setAsk("reopen")}>
                  {t("Rouvrir pour réviser")}
                </DropdownMenuItem>
              </RowMenu>
            </div>
          ) : (
            <p className="muted">
              {t("Contresignature de l’architecte attendue.")}
            </p>
          )}
        </>
      )}
      {d.status === "signed" && d.direct && (
        <p className="success">{t("Transmis à Mikado Pro pour facturation.")}</p>
      )}
      {d.status === "signed" && !d.direct && (
        <p className="success">
          {tx("Contresigné par {architectName} le {v1}, transmis pour facturation.", { architectName: d.architectName, v1: when(lang, d.architectSignedAt!) })}
        </p>
      )}
      {d.status === "invoiced" && (
        <div>
          <p className={d.paidAt ? "success" : undefined}>
            {tx("{v1} Facture {v2} émise par Mikado Deco le {v3}{v4}.", { v1: d.paidAt ? (
              <strong>{tx("Payé le {v1}.", { v1: when(lang, d.paidAt) })}</strong>
            ) : (
              <strong>{t("Facturé, en attente de paiement.")}</strong>
            ), v2: d.invoiceNumber ?? t("sans numéro comptable"), v3: when(lang, d.invoicedAt!), v4: d.dueDate &&
              !d.paidAt &&
              t(", échéance le {v1}", { v1: screenDay(lang, d.dueDate) }) })}
          </p>
          {d.balance && (
            <dl className="invoice-steps">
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
      {failure && !ask && (
        <p role="alert" className="error">
          {failure}
        </p>
      )}
      {ask === "sign" && (
        <ConfirmFormDialog
          title={t("Contresigner la commande ?")}
          confirmLabel={t("Contresigner")}
          busy={busy}
          onClose={() => setAsk(null)}
          onConfirm={() => signForm.current?.requestSubmit()}
        >
          <p>
            {signPreview?.kind === "architect"
              ? t("La commande part chez Mikado Pro, qui facture {v1} TVAC à votre bureau. {client} reçoit un e-mail de confirmation.", { v1: money(signPreview.gross), client: d.clientName })
              : t("La commande part chez Mikado Pro pour facturation. {client} reçoit un e-mail de confirmation.", { client: d.clientName })}
          </p>
          <form
            ref={signForm}
            className="decision-sign"
            onSubmit={(e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              data.set("intent", "sign");
              f.submit(data, { method: "post" });
            }}
          >
            <input type="hidden" name="seal" value={signPreview?.seal ?? ""} />
            {signPreview?.studioName ? (
              <p>{t("Vous signez au nom de {studio}.", { studio: signPreview.studioName })}</p>
            ) : (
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
            )}
            <label className="decision-confirm">
              <Checkbox name="confirm" required />
              <span>
                {t("Je confirme la commande telle qu’acceptée par mon client et la transmets à Mikado Pro pour facturation.")}
              </span>
            </label>
          </form>
          {failure && (
            <p role="alert" className="error">
              {failure}
            </p>
          )}
        </ConfirmFormDialog>
      )}
      {ask === "reopen" && (
        <ConfirmDialog
          title={t("Rouvrir le devis ?")}
          confirmLabel={t("Rouvrir le devis")}
          danger
          busy={busy}
          onClose={() => setAsk(null)}
          onConfirm={() => {
            f.submit({ intent: "reopen" }, { method: "post" });
          }}
        >
          <p>
            {t("{client} reçoit un e-mail, son accord est annulé et son lien se ferme. Vous lui enverrez la nouvelle version.", { client: d.clientName })}
          </p>
          {failure && (
            <p role="alert" className="error">
              {failure}
            </p>
          )}
        </ConfirmDialog>
      )}
    </section>
  );
}
