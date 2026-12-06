import {
  Link,
  useFetcher,
  useLoaderData,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import { context, requireAdmin } from "../services/context.server";
import {
  addCredit,
  invoiceQueue,
  markInvoiced,
  markPaid,
  remindOverdue,
} from "../services/decision.server";
import { readForm } from "../services/form.server";
import { money } from "../domain/quote";
import { pageTitle } from "../domain/brand";

export const meta = () => [{ title: pageTitle("À facturer") }];

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  requireAdmin(c);
  // Les rappels de 48 h partent aussi à l'ouverture de cette page.
  await remindOverdue().catch((e) => console.error("[rappels]", e));
  return { rows: await invoiceQueue(c.shop) };
}

export async function action({ request }: ActionFunctionArgs) {
  const c = await context(request);
  requireAdmin(c);
  const form = await readForm(request);
  const id = Number(form.get("id"));
  try {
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
    );
    return {
      ok: credit
        ? `Noté comme facturé, crédit parrainage de ${money(credit)} déduit.`
        : "Noté comme facturé.",
    };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Action impossible." };
  }
}

const day = (iso: string) =>
  new Date(iso).toLocaleDateString("fr-BE", { timeZone: "Europe/Brussels" });

type Row = Awaited<ReturnType<typeof invoiceQueue>>[number];

function InvoiceForm({ row }: { row: Row }) {
  const f = useFetcher<{ ok?: string; error?: string }>();
  const in30 = new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 10);
  return (
    <f.Form
      method="post"
      className="invoice-form"
      onSubmit={(e) => {
        // Sans retour possible depuis l'écran : on demande confirmation.
        const credit = row.referralCredit
          ? `\n\nCrédit parrainage déduit : ${money(row.referralCredit)} HTVA. Montant à facturer : ${money(row.billing!.net - row.referralCredit)} HTVA. Le crédit est verrouillé sur cette facture.`
          : "";
        if (
          !window.confirm(
            `Marquer le devis ${row.number} comme facturé ? Il quittera la liste « À facturer ».${credit}`,
          )
        )
          e.preventDefault();
      }}
    >
      <input type="hidden" name="id" value={row.id} />
      <input type="hidden" name="credit" value={row.referralCredit} />
      <label>
        Échéance
        <input type="date" name="dueDate" defaultValue={in30} required />
      </label>
      <button className="primary" disabled={f.state !== "idle"}>
        {f.state !== "idle" ? "Enregistrement…" : "Marquer comme facturé"}
      </button>
      {f.data?.error && <span className="error">{f.data.error}</span>}
    </f.Form>
  );
}

/** Facture émise : noter le paiement, ou un avoir sur la marchandise. */
function PaymentForms({ row }: { row: Row }) {
  const paid = useFetcher<{ ok?: string; error?: string }>();
  const credit = useFetcher<{ ok?: string; error?: string }>();
  const today = new Date().toISOString().slice(0, 10);
  const error = paid.data?.error || credit.data?.error;
  return (
    <div className="payment-forms">
      {row.paidAt ? (
        <span className="invoice-paid">Payé le {day(row.paidAt)}</span>
      ) : (
        <paid.Form
          method="post"
          className="invoice-form"
          onSubmit={(e) => {
            if (
              !window.confirm(
                `Noter la facture du devis ${row.number} comme payée ? La commission de parrainage devient acquise.`,
              )
            )
              e.preventDefault();
          }}
        >
          <input type="hidden" name="id" value={row.id} />
          <input type="hidden" name="intent" value="paid" />
          <label>
            Payé le
            <input
              type="date"
              name="paidOn"
              defaultValue={today}
              max={today}
              required
            />
          </label>
          <button disabled={paid.state !== "idle"}>Noter payé</button>
        </paid.Form>
      )}
      {row.billing?.kind === "architect" && (
        <details className="invoice-credit">
          <summary>
            {row.credited > 0
              ? `Avoirs : ${money(row.credited)} HTVA`
              : "Noter un avoir"}
          </summary>
          <credit.Form method="post" className="invoice-form">
            <input type="hidden" name="id" value={row.id} />
            <input type="hidden" name="intent" value="credit" />
            <label>
              Marchandise HTVA au prix pro, en €
              <input
                name="amount"
                inputMode="decimal"
                required
                placeholder="0,00"
              />
            </label>
            <button disabled={credit.state !== "idle"}>Ajouter l'avoir</button>
          </credit.Form>
        </details>
      )}
      {error && <span className="error">{error}</span>}
    </div>
  );
}

function Amount({ row }: { row: Row }) {
  const b = row.billing;
  if (!b) return <span className="muted">Après contresignature</span>;
  const gross = b.gross ?? (b.kind === "direct" ? row.clientGross : null);
  if (b.kind !== "architect")
    return (
      <span className="invoice-amount">
        <strong>{money(b.net)} HTVA</strong>
        {gross !== null && <small>{money(gross)} TVAC</small>}
      </span>
    );
  return (
    <span className="invoice-amount">
      <strong>{money(b.net)} HTVA</strong>
      <small>
        Marchandise publique {money(b.merchandisePublic!)}, prix pro −{" "}
        {b.discount} %{b.className ? ` (${b.className})` : ""} ligne par ligne :{" "}
        {money(b.merchandisePro!)}
        {b.delivery
          ? ` · livraison ${b.deliveryPercent} % : ${money(b.delivery)}`
          : ""}
        {gross !== null ? ` · ${money(gross)} TVAC` : ""}
      </small>
      {row.deposit && (
        <small>
          Acompte {row.deposit.percent} %{row.deposit.small ? " (petit projet)" : ""} :{" "}
          {money(row.deposit.amount)} HTVA
        </small>
      )}
      {row.referralCredit > 0 && (
        <span className="invoice-referral">
          {row.status === "signed" ? (
            <>
              Crédit parrainage à déduire −{money(row.referralCredit)} · à
              facturer <strong>{money(b.net - row.referralCredit)} HTVA</strong>
            </>
          ) : (
            <>
              Crédit parrainage déduit de cette facture −
              {money(row.referralCredit)}
            </>
          )}
        </span>
      )}
    </span>
  );
}

export default function ToInvoice() {
  const { rows } = useLoaderData<typeof loader>();
  const groups = [
    {
      key: "signed",
      title: "À facturer",
      help: "Contresignés ou commandés directement par l’architecte. Fixez l’échéance une fois la facture faite.",
      rows: rows.filter((r) => r.status === "signed"),
    },
    {
      key: "accepted",
      title: "En attente de contresignature",
      help: "Le client a accepté ; l’architecte a 48 h pour contresigner. Rien n’est facturé avant.",
      rows: rows.filter((r) => r.status === "accepted"),
    },
    {
      key: "invoiced",
      title: "Facturés, en attente de paiement",
      help: "Notez le paiement : la commission de parrainage du devis n’est acquise qu’à ce moment-là. Un avoir la réduit.",
      rows: rows.filter((r) => r.status === "invoiced" && !r.paidAt),
    },
    {
      key: "paid",
      title: "Payés ces 30 derniers jours",
      help: "",
      rows: rows.filter((r) => r.status === "invoiced" && r.paidAt),
    },
  ];
  return (
    <main className="workspace invoice-page">
      <header className="list-header">
        <div>
          <h1>À facturer</h1>
          <p>
            Les propositions acceptées en ligne par les clients des architectes.
            Mikado Deco facture l’architecte au prix pro.
          </p>
        </div>
      </header>
      {groups.map((g) => (
        <section key={g.key} className="list-card invoice-group">
          <div className="invoice-group-head">
            <h2>
              {g.title} <span className="muted">· {g.rows.length}</span>
            </h2>
            {g.help && <p className="muted">{g.help}</p>}
          </div>
          {g.rows.length === 0 ? (
            <p className="muted invoice-empty">Rien pour l’instant.</p>
          ) : (
            <ul className="invoice-list">
              {g.rows.map((r) => (
                <li key={r.id} id={`decision-${r.id}`} className={r.late ? "is-late" : undefined}>
                  <div className="invoice-what">
                    <Link to={`/app/quotes/${r.quoteId}`}>
                      {r.number} · {r.project}
                    </Link>
                    <span className="muted">
                      {r.direct ? (
                        <>
                          {r.firm} · commande directe de {r.client}, sans
                          signature du client, le {day(r.acceptedAt)}
                        </>
                      ) : (
                        <>
                          {r.firm} · client {r.client} · accepté le{" "}
                          {day(r.acceptedAt)}
                          {r.architectSignedAt &&
                            ` · contresigné le ${day(r.architectSignedAt)}`}
                        </>
                      )}
                    </span>
                    {r.late && (
                      <span className="notice">
                        Délai de 48 h dépassé le {day(r.deadline)}
                      </span>
                    )}
                  </div>
                  <Amount row={r} />
                  {r.status === "signed" && <InvoiceForm row={r} />}
                  {r.status === "invoiced" && (
                    <div className="invoice-after">
                      {r.dueDate && !r.paidAt && (
                        <span className="muted">
                          Échéance le {day(r.dueDate)}
                        </span>
                      )}
                      <PaymentForms row={r} />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </main>
  );
}
