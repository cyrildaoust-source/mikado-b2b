import { SearchField } from "~/components/ui/search-field";
import { Count } from "~/components/ui/count";
import { DateListe } from "~/components/DateListe";
import { dateFiche } from "~/lib/dates";
import { StatusBadge } from "~/components/StatusBadge";
import { DateInput } from "~/components/ui/date-input";
// Contrat (constat 1, 14/12/2026) : chaque ligne porte `odoo` (n°, échéance, état, restant dû et avoirs en centimes, lus dans Odoo) ou null ;
// `odooAvailable` faux (démo, Odoo absent ou en panne) : la saisie à la main (intents par défaut, paid, credit) reste derrière « Saisir à la main ».
// `odooCreate` dit si « Créer la facture dans Odoo » (intent odoo-create) peut aboutir : live, simulation (démo) ou disabled.
import { useEffect, useState, type ReactNode } from "react";
import {
  Form,
  Link,
  useFetcher,
  useLoaderData,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
  type ShouldRevalidateFunctionArgs,
} from "react-router";
import { context, requireAdmin } from "../services/context.server";
import {
  addCredit,
  cancelSignedDecision,
  invoiceQueue,
  markInvoiced,
  markPaid,
  remindOverdue,
} from "../services/decision.server";
import { readForm } from "../services/form.server";
import { releaseCredit, reserveCredit } from "../services/referral.server";
import { billingMode } from "../services/billing-v2.server";
import {
  applyOdooFacts,
  readOdooInvoices,
  requestOdooInvoice,
} from "../services/odoo-invoices.server";
import { money } from "../domain/format";
import { pageTitle } from "../domain/brand";
import { publicMessage } from "../services/errors.server";
import { Modal } from "../components/quote/Modal";
import { useUndoAfter } from "../components/ui/undo";
import { SortHeader, SortSheet, onlySortChanged, sortRows, useSort, type Sort } from "../components/lists/Sort";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";

export const meta = () => [{ title: pageTitle("À facturer") }];

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  requireAdmin(c);
  // Les rappels de 48 h partent aussi à l'ouverture de cette page.
  await remindOverdue().catch((e) => console.error("[rappels]", e));
  const q = (new URL(request.url).searchParams.get("q") || "").trim();
  let rows = await invoiceQueue(c.shop);
  // Constat 1 : ce qu'Odoo établit (facture validée, soldée) passe dans la file.
  const billable = rows.filter((r) => r.status !== "accepted");
  const read = await readOdooInvoices(c.shop, billable);
  if (await applyOdooFacts(c.shop, billable, read)) rows = await invoiceQueue(c.shop);
  // Constat 40 : une facture payée depuis longtemps se retrouve pour un avoir.
  const found = q ? await invoiceQueue(c.shop, q) : null;
  const more = found?.filter((r) => !read.byDecision.has(r.id)) ?? [];
  const extra = read.available && more.length
    ? (await readOdooInvoices(c.shop, more)).byDecision
    : new Map();
  const withOdoo = <T extends { id: number }>(r: T) => ({
    ...r,
    odoo: read.byDecision.get(r.id) ?? extra.get(r.id) ?? null,
  });
  return {
    rows: rows.map(withOdoo),
    q,
    found: found?.map(withOdoo) ?? null,
    odooAvailable: read.available,
    odooCreate: billingMode(c.shop),
  };
}

export async function action({ request }: ActionFunctionArgs) {
  const c = await context(request);
  requireAdmin(c);
  const form = await readForm(request);
  const id = Number(form.get("id"));
  try {
    if (form.get("intent") === "reserve") {
      const amount = await reserveCredit(
        c.shop,
        id,
        Number(form.get("credit") || 0),
        c.user?.id ?? null,
      );
      return { ok: `Crédit de ${money(amount)} réservé sur cette facture.` };
    }
    if (form.get("intent") === "cancel") {
      await cancelSignedDecision(c.shop, id, c.user?.id ?? null, String(form.get("reason") || ""));
      return { ok: "Commande annulée : le devis est archivé." };
    }
    if (form.get("intent") === "release") {
      await releaseCredit(c.shop, id);
      return { ok: "Crédit libéré, il revient au solde." };
    }
    if (form.get("intent") === "odoo-create") {
      const label = await requestOdooInvoice(
        c.shop,
        id,
        c.actor ?? null,
        form.get("milestoneConfirmed") === "true",
      );
      return { ok: `Brouillon Odoo demandé : ${label}.` };
    }
    if (form.get("intent") === "paid") {
      await markPaid(
        c.shop,
        id,
        c.user?.id ?? null,
        String(form.get("paidOn") || ""),
      );
      return { ok: "Paiement noté." };
    }
    if (form.get("intent") === "credit") {
      const euros = Number(
        String(form.get("amount") || "")
          .replace(/\s/g, "")
          .replace(",", "."),
      );
      const left = await addCredit(
        c.shop,
        id,
        Math.round(euros * 100),
        c.user?.id ?? null,
      );
      return {
        ok: left
          ? `Avoir noté. Crédit parrainage restant sur la facture : ${money(left)}.`
          : "Avoir noté.",
      };
    }
    const credit = await markInvoiced(
      c.shop,
      id,
      c.user?.id ?? null,
      String(form.get("dueDate") || ""),
      Number(form.get("credit") || 0),
      String(form.get("invoiceNumber") || ""),
    );
    return {
      ok: credit
        ? `Noté comme facturé, crédit parrainage de ${money(credit)} déduit.`
        : "Noté comme facturé.",
    };
  } catch (e) {
    return { error: publicMessage(e, "a-facturer") };
  }
}

// Dates : formats uniques de lib/dates.ts (relecture du 14/12/2026, défaut 21).
const day = (iso: string) => dateFiche(iso);
const shortDay = (iso: string) => dateFiche(iso);

/** Changer de tri ne relit pas la file : elle se trie à l'écran. */
export function shouldRevalidate(args: ShouldRevalidateFunctionArgs) {
  return onlySortChanged(args) ? false : args.defaultShouldRevalidate;
}

type Row = Awaited<ReturnType<typeof invoiceQueue>>[number] & { odoo?: { number: string | null } | null };
type Done = (message: string) => void;

/** Montant de la ligne : facturé à l'architecte au prix pro, ou au client. */
const amountOf = (r: Row) => r.billing?.net ?? r.clientNet;
/** Date de l'étape où en est la ligne. */
function dateOf(r: Row) {
  if (r.paidAt) return r.paidAt;
  if (r.status === "invoiced" && r.invoicedAt) return r.invoicedAt;
  return r.architectSignedAt ?? r.acceptedAt;
}

/** Fenêtre d'une action : le message de réussite remonte à la page. */
function useDone(onDone: Done, onClose: () => void) {
  const f = useFetcher<{ ok?: string; error?: string }>();
  useEffect(() => {
    if (f.state === "idle" && f.data?.ok) {
      onDone(f.data.ok);
      onClose();
    }
  }, [f.state, f.data]);
  return f;
}

/**
 * Constat 39 : réserver le crédit proposé avant d'établir la facture dans la
 * comptabilité ; les autres factures du bureau se recalculent sans lui.
 */
function CreditReservation({ row }: { row: Row }) {
  const f = useFetcher<{ ok?: string; error?: string }>();
  useUndoAfter(f, (sent) => {
    const reserved = sent.get("intent") === "reserve";
    return {
      label: reserved ? `Crédit réservé sur ${row.number}` : `Crédit libéré sur ${row.number}`,
      action: "/app/a-facturer",
      data: { id: String(row.id), credit: String(row.referralCredit), intent: reserved ? "release" : "reserve" },
    };
  });
  return (
    <f.Form method="post" className="invoice-form invoice-reserve">
      <input type="hidden" name="id" value={row.id} />
      <input type="hidden" name="credit" value={row.referralCredit} />
      {row.creditReserved ? (
        <>
          <span className="muted">Crédit de {money(row.referralCredit)} réservé.</span>
          <Button variant="link" name="intent" value="release" disabled={f.state !== "idle"}>
            Libérer
          </Button>
        </>
      ) : (
        <Button variant="link"
          name="intent"
          value="reserve"
          disabled={f.state !== "idle"}
          title="Les autres factures du bureau se recalculent sans ce crédit."
        >
          Réserver le crédit de {money(row.referralCredit)}
        </Button>
      )}
      {f.data?.error && <span className="error">{f.data.error}</span>}
    </f.Form>
  );
}

function InvoiceDialog({ row, onDone, onClose }: { row: Row; onDone: Done; onClose: () => void }) {
  const f = useDone(onDone, onClose);
  const in30 = new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 10);
  const net = amountOf(row);
  return (
    <Modal title={`Facturer ${row.number}`} onClose={onClose}>
      <p>
        <strong>{money(net - row.referralCredit)} HTVA</strong>
        {row.referralCredit > 0 && (
          <span className="muted"> · crédit parrainage de {money(row.referralCredit)} déduit et verrouillé</span>
        )}
      </p>
      <f.Form method="post" className="lt-form">
        <input type="hidden" name="id" value={row.id} />
        <input type="hidden" name="credit" value={row.referralCredit} />
        {/* Constat 84 : la pièce comptable, unique, relie la décision à la comptabilité. */}
        <label>
          N° de facture
          <Input name="invoiceNumber" required maxLength={60} placeholder="F2026-0123" autoComplete="off" />
        </label>
        <label>
          Échéance
          <DateInput name="dueDate" defaultValue={in30} required />
        </label>
        {f.data?.error && <span className="error" role="alert">{f.data.error}</span>}
        <div className="modal-actions">
          <Button variant="outline" type="button" onClick={onClose}>
            Annuler
          </Button>
          <Button disabled={f.state !== "idle"}>
            {f.state !== "idle" ? "Enregistrement…" : "Marquer facturé"}
          </Button>
        </div>
      </f.Form>
      {row.billing?.kind === "architect" && (row.referralCredit > 0 || row.creditReserved) && (
        <CreditReservation row={row} />
      )}
    </Modal>
  );
}

function PaidDialog({ row, onDone, onClose }: { row: Row; onDone: Done; onClose: () => void }) {
  const f = useDone(onDone, onClose);
  const today = new Date().toISOString().slice(0, 10);
  return (
    <Modal title={`Paiement de ${row.number}`} onClose={onClose}>
      <p className="muted">La commission de parrainage devient acquise.</p>
      <f.Form method="post" className="lt-form">
        <input type="hidden" name="id" value={row.id} />
        <input type="hidden" name="intent" value="paid" />
        <label>
          Payé le
          <DateInput name="paidOn" defaultValue={today} max={today} required />
        </label>
        {f.data?.error && <span className="error" role="alert">{f.data.error}</span>}
        <div className="modal-actions">
          <Button variant="outline" type="button" onClick={onClose}>
            Annuler
          </Button>
          <Button disabled={f.state !== "idle"}>
            Noter payé
          </Button>
        </div>
      </f.Form>
    </Modal>
  );
}

/** Avoir sur la marchandise : il réduit la facture et la commission. */
function CreditNoteDialog({ row, onDone, onClose }: { row: Row; onDone: Done; onClose: () => void }) {
  const f = useDone(onDone, onClose);
  return (
    <Modal title={`Avoir sur ${row.number}`} onClose={onClose}>
      {row.credited > 0 && <p className="muted">Déjà noté : {money(row.credited)} HTVA.</p>}
      <f.Form method="post" className="lt-form">
        <input type="hidden" name="id" value={row.id} />
        <input type="hidden" name="intent" value="credit" />
        <label>
          Marchandise HTVA au prix pro, en €
          <Input name="amount" inputMode="decimal" required placeholder="0,00" />
        </label>
        {f.data?.error && <span className="error" role="alert">{f.data.error}</span>}
        <div className="modal-actions">
          <Button variant="outline" type="button" onClick={onClose}>
            Annuler
          </Button>
          <Button disabled={f.state !== "idle"}>
            Ajouter l'avoir
          </Button>
        </div>
      </f.Form>
    </Modal>
  );
}

/**
 * Commande d'essai ou faite par erreur (test complet du 14/12/2026) : Mikado
 * Deco l'annule avant facture. Rien ne part chez le client ni chez les
 * fournisseurs ; le devis est archivé, la décision reste au journal.
 */
function CancelDialog({ row, onDone, onClose }: { row: Row; onDone: Done; onClose: () => void }) {
  const f = useDone(onDone, onClose);
  return (
    <Modal title={`Annuler la commande ${row.number}`} onClose={onClose}>
      <p className="muted">Le devis est archivé. Rien n'est envoyé au client.</p>
      <f.Form method="post" className="lt-form">
        <input type="hidden" name="id" value={row.id} />
        <label>
          Raison
          <Input name="reason" required minLength={3} maxLength={500} placeholder="Commande d'essai" />
        </label>
        {f.data?.error && <span className="error" role="alert">{f.data.error}</span>}
        <div className="modal-actions">
          <Button variant="outline" type="button" onClick={onClose}>
            Garder
          </Button>
          <Button variant="destructive" name="intent" value="cancel" disabled={f.state !== "idle"}>
            {f.state !== "idle" ? "Annulation…" : "Annuler la commande"}
          </Button>
        </div>
      </f.Form>
    </Modal>
  );
}

function OdooDialog({ row, onDone, onClose }: { row: Row; onDone: Done; onClose: () => void }) {
  const f = useDone(onDone, onClose);
  return (
    <Modal title={`Créer la facture de ${row.number} dans Odoo`} onClose={onClose}>
      <p className="muted">
        Un brouillon part dans Odoo pour {row.firm} : {row.billing ? money(row.billing.net) : "montant du devis"} HTVA. Il se valide dans Odoo.
      </p>
      <f.Form method="post" className="lt-form">
        <input type="hidden" name="id" value={row.id} />
        {f.data?.error && <span className="error" role="alert">{f.data.error}</span>}
        <div className="modal-actions">
          <Button variant="outline" type="button" onClick={onClose}>
            Annuler
          </Button>
          <Button name="intent" value="odoo-create" disabled={f.state !== "idle"}>
            {f.state !== "idle" ? "Envoi…" : "Créer le brouillon"}
          </Button>
        </div>
      </f.Form>
    </Modal>
  );
}

/**
 * Constat 9 : le calcul complet, replié. Facturé et solde n'apparaissent que
 * s'ils diffèrent du total (avoir, crédit de parrainage).
 */
function Detail({ row }: { row: Row }) {
  const b = row.billing;
  const lines: [ReactNode, string, boolean?][] = [];
  if (b?.kind === "architect") {
    lines.push(["Prix public", money(b.merchandisePublic!)]);
    lines.push([
      `Remise${b.className ? ` ${b.className}` : ""} −${b.discount} %`,
      `−${money(b.merchandisePublic! - b.merchandisePro!)}`,
    ]);
    lines.push(["Marchandise prix pro", money(b.merchandisePro!)]);
    if (b.delivery) lines.push([`Livraison ${b.deliveryPercent} %`, money(b.delivery)]);
  }
  if (b) {
    const gross = b.gross ?? (b.kind === "direct" ? row.clientGross : null);
    lines.push(["Total HTVA", money(b.net), true]);
    if (gross !== null) {
      lines.push(["TVA", money(b.tax ?? gross - b.net)]);
      lines.push(["Total TVAC", money(gross)]);
    }
  } else {
    lines.push(["Accepté par le client", `${money(row.clientGross)} TVAC`]);
  }
  const x = row.balance;
  if (x && (x.creditNotes || x.referral)) {
    if (x.creditNotes) lines.push(["Avoirs", `−${money(x.creditNotes)}`]);
    if (x.referral)
      lines.push([
        row.status === "invoiced" ? "Crédit parrainage déduit" : row.creditReserved ? "Crédit parrainage réservé" : "Crédit parrainage à déduire",
        `−${money(x.referral)}`,
      ]);
    lines.push([row.paidAt ? "Solde réglé" : "Solde", money(x.due), true]);
  }
  if (row.deposit && x && x.deposit !== null && row.status === "signed")
    lines.push([
      `Acompte ${row.deposit.percent} %${row.deposit.small ? " (petit projet)" : ""}`,
      money(x.deposit),
    ]);
  return (
    <details className="lt-detail">
      <summary>Détail</summary>
      <dl>
        {lines.map(([k, v, strong], i) => (
          <div key={i} className={strong ? "is-total" : undefined}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <p className="muted">
        {row.direct
          ? `Commande directe de ${row.client}, le ${day(row.acceptedAt)}`
          : `Client ${row.client} · accepté le ${day(row.acceptedAt)}${
              row.architectSignedAt ? ` · contresigné le ${day(row.architectSignedAt)}` : ""
            }`}
      </p>
    </details>
  );
}

/** Statut de la ligne, dans le lexique des étapes (constat 7). */
function Status({ r }: { r: Row }) {
  if (r.status === "accepted")
    return r.late ? (
      <span className="lt-status">
        <StatusBadge status="late">Contresignature en retard</StatusBadge>
        <small>depuis le {shortDay(r.deadline)}</small>
      </span>
    ) : (
      <span className="lt-status">
        <StatusBadge status="accepted">Accepté</StatusBadge>
        <small>à contresigner avant le {shortDay(r.deadline)}</small>
      </span>
    );
  if (r.status === "signed")
    return (
      <span className="lt-status">
        <StatusBadge status="signed">Contresigné</StatusBadge>
        {r.direct && <small>commande directe</small>}
      </span>
    );
  return (
    <span className="lt-status">
      <StatusBadge status={r.paidAt ? "paid" : "invoiced"}>{r.paidAt ? "Payé" : "Facturé"}</StatusBadge>
      <small className="lt-wrap">
        {r.odoo?.number ?? r.invoiceNumber ?? "sans n° comptable"}
        {r.paidAt
          ? ` · le ${shortDay(r.paidAt)}`
          : r.dueDate
            ? ` · échéance ${shortDay(r.dueDate)}`
            : ""}
      </small>
      {r.accountingIssue && <small className="danger-text">Comptabilité : {r.accountingIssue}</small>}
    </span>
  );
}

type Open = { kind: "invoice" | "paid" | "credit" | "cancel" | "odoo"; row: Row } | null;

/** Odoo lu : la facture se crée dans Odoo, la saisie à la main passe dans « … » (constat 1). */
function Actions({ r, open, odoo }: { r: Row; open: (o: Open) => void; odoo: boolean }) {
  const credit = r.status === "invoiced" && r.billing?.kind === "architect";
  const cancel = r.status === "signed";
  const invoice = r.status === "signed";
  const paid = r.status === "invoiced" && !r.paidAt;
  const manual = odoo && (invoice || paid);
  return (
    <div className="lt-actions">
      {invoice && (
        <Button
          type="button"
          onClick={() => open({ kind: odoo ? "odoo" : "invoice", row: r })}
        >
          {odoo ? "Créer dans Odoo" : "Facturer"}
        </Button>
      )}
      {paid && !odoo && (
        <Button variant="outline"
          type="button"
          onClick={() => open({ kind: "paid", row: r })}
          title="La commission de parrainage n'est acquise qu'au paiement. Un avoir la réduit."
        >
          Noter payé
        </Button>
      )}
      {(credit || cancel || manual) && (
        <details className="lt-menu">
          <summary aria-label={`Autres actions pour ${r.number}`} title="Autres actions">
            …
          </summary>
          <div>
            {manual && (
              <button type="button" onClick={() => open({ kind: invoice ? "invoice" : "paid", row: r })}>
                Saisir à la main
              </button>
            )}
            {credit && (
              <button type="button" onClick={() => open({ kind: "credit", row: r })}>
                {r.credited > 0 ? `Avoirs : ${money(r.credited)}` : "Noter un avoir"}
              </button>
            )}
            {cancel && (
              <button type="button" onClick={() => open({ kind: "cancel", row: r })}>
                Annuler la commande
              </button>
            )}
          </div>
        </details>
      )}
    </div>
  );
}

function InvoiceTable({ rows, sort, open, odoo }: { rows: Row[]; sort: Sort; open: (o: Open) => void; odoo: boolean }) {
  const sorted = sortRows(rows, sort, (r, key) =>
    key === "montant" ? amountOf(r) : new Date(dateOf(r)).getTime(),
  );
  return (
    <table className="lt-table invoice-table">
      <thead>
        <tr>
          <th scope="col">Projet</th>
          <SortHeader column="date" sort={sort}>
            Date
          </SortHeader>
          <SortHeader column="montant" sort={sort} className="lt-num">
            Montant HTVA
          </SortHeader>
          <th scope="col">Statut</th>
          <th scope="col">
            <span className="visually-hidden">Actions</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {sorted.map((r) => {
          const b = r.billing;
          return (
            <tr key={r.id} id={`decision-${r.id}`} className={r.late ? "is-late" : undefined}>
              <td className="lt-main">
                <Link to={`/app/quotes/${r.quoteId}`} className="lt-title" title={`${r.number} · ${r.project}`}>
                  {r.number} · {r.project}
                </Link>
                <small className="lt-wrap">{r.firm}</small>
              </td>
              <td data-label="Date"><DateListe value={dateOf(r)} /></td>
              <td data-label="Montant" className="lt-num">
                <span>
                  <strong>{money(amountOf(r))} HTVA</strong>
                  {b?.kind === "architect" && b.discount ? ` · −${b.discount} %` : ""}
                </span>
                <Detail row={r} />
              </td>
              <td data-label="Statut">
                <Status r={r} />
              </td>
              <td className="lt-end">
                <Actions r={r} open={open} odoo={odoo} />
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export default function ToInvoice() {
  const { rows, q, found, odooAvailable } = useLoaderData<typeof loader>();
  // La file arrive de la plus ancienne à la plus récente : l'urgent d'abord.
  const sort = useSort({ key: "date", dir: "asc" });
  const [dialog, setDialog] = useState<Open>(null);
  const [notice, setNotice] = useState("");
  const close = () => setDialog(null);
  const groups = [
    { key: "signed", title: "À facturer", rows: rows.filter((r) => r.status === "signed") },
    { key: "accepted", title: "En attente de contresignature", rows: rows.filter((r) => r.status === "accepted") },
    { key: "invoiced", title: "À encaisser", rows: rows.filter((r) => r.status === "invoiced" && !r.paidAt) },
    { key: "paid", title: "Payés (30 j)", rows: rows.filter((r) => r.status === "invoiced" && r.paidAt) },
  ];
  return (
    <main className="workspace invoice-page">
      <header className="list-header">
        <div>
          <h1>À facturer</h1>
        </div>
      </header>
      {notice && (
        <p role="status" className="success">
          {notice}
        </p>
      )}
      <div className="lt-filters lt-bare">
        <Form method="get" role="search" className="lt-search">
          <SearchField
            name="q"
            defaultValue={q}
            aria-label="Rechercher une facture"
            placeholder="Rechercher un devis, un client…"
            title="N° de facture, devis, projet ou bureau"
          />
        </Form>
        <SortSheet sort={sort} />
      </div>
      {found && (
        <section className="list-card invoice-group">
          <div className="invoice-group-head">
            <h2>
              « {q} »<Count>{found.length}</Count>
            </h2>
          </div>
          {found.length ? (
            <InvoiceTable rows={found} sort={sort} open={setDialog} odoo={odooAvailable} />
          ) : (
            <p className="muted invoice-empty">Aucune facture émise ne correspond.</p>
          )}
        </section>
      )}
      {groups.map((g) => (
        <section key={g.key} className="list-card invoice-group">
          <div className="invoice-group-head">
            <h2>
              {g.title}<Count>{g.rows.length}</Count>
            </h2>
          </div>
          {g.rows.length === 0 ? (
            <p className="muted invoice-empty">Rien pour l’instant.</p>
          ) : (
            <InvoiceTable rows={g.rows} sort={sort} open={setDialog} odoo={odooAvailable} />
          )}
        </section>
      ))}
      {dialog?.kind === "invoice" && <InvoiceDialog row={dialog.row} onDone={setNotice} onClose={close} />}
      {dialog?.kind === "paid" && <PaidDialog row={dialog.row} onDone={setNotice} onClose={close} />}
      {dialog?.kind === "credit" && <CreditNoteDialog row={dialog.row} onDone={setNotice} onClose={close} />}
      {dialog?.kind === "odoo" && <OdooDialog row={dialog.row} onDone={setNotice} onClose={close} />}
      {dialog?.kind === "cancel" && <CancelDialog row={dialog.row} onDone={setNotice} onClose={close} />}
    </main>
  );
}
