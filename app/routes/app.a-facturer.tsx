import { useState } from "react";
import {
  Form,
  Link,
  useFetcher,
  useLoaderData,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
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
import { reconcileAccounting } from "../services/accounting.server";
import { money } from "../domain/format";
import { pageTitle } from "../domain/brand";
import { publicMessage } from "../services/errors.server";
import { decisionOrders, orderFromDecision } from "../services/conversion.server";
import { publishStatusAfter } from "../services/program-status.server";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import { useT } from "../i18n/react";
import { useConfirmation } from "../components/Confirmation";
import { voirPlus } from "../lib/voir-plus";
import { VoirPlus } from "../components/VoirPlus";

export const meta = () => [{ title: pageTitle("À facturer") }];

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  requireAdmin(c);
  // Les rappels de 48 h partent aussi à l'ouverture de cette page.
  await remindOverdue().catch((e) => console.error("[rappels]", e));
  const q = (new URL(request.url).searchParams.get("q") || "").trim();
  const url = new URL(request.url);
  const rows = await invoiceQueue(c.shop);
  // Chaque groupe montre 25 lignes, « Voir plus » pour les suivantes
  // (14/12/2026) ; le compte du titre porte sur tout le groupe.
  const group = (key: string, page: string, title: string, help: string, of: typeof rows) => ({
    key,
    title,
    help,
    // Lien d'un e-mail (`?dossier=12#decision-12`) : la tranche du dossier est là.
    page: voirPlus(url, page).cut(of, of.length, (r) => r.id === focus),
  });
  const focus = Number(url.searchParams.get("dossier")) || null;
  const results = voirPlus(url, "resultats");
  const found = q ? await invoiceQueue(c.shop, q, results.take) : null;
  const orders = await decisionOrders([...rows, ...(found ?? [])].map((r) => r.quoteId));
  return {
    groups: [
      group(
        "signed",
        "a-facturer",
        "À facturer",
        "Contresignés ou commandés directement par l’architecte. Fixez l’échéance une fois la facture faite.",
        rows.filter((r) => r.status === "signed"),
      ),
      group(
        "accepted",
        "contresignature",
        "En attente de contresignature",
        "Le client a accepté ; l’architecte a 48 h pour contresigner. Rien n’est facturé avant.",
        rows.filter((r) => r.status === "accepted"),
      ),
      group(
        "invoiced",
        "impayes",
        "Facturés, en attente de paiement",
        "Notez le paiement : la commission de parrainage du devis n’est acquise qu’à ce moment-là. Un avoir la réduit.",
        rows.filter((r) => r.status === "invoiced" && !r.paidAt),
      ),
      group(
        "paid",
        "payes",
        "Payés ces 30 derniers jours",
        "",
        rows.filter((r) => r.status === "invoiced" && r.paidAt),
      ),
    ],
    // Constat 40 : une facture payée depuis longtemps se retrouve pour un avoir.
    q,
    found: found ? results.cut(found) : null,
    /** Audit S1 : commande Shopify liée à chaque devis, par numéro de devis. */
    orders: Object.fromEntries(orders),
    shop: c.shop,
    connected: Boolean(c.admin),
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
    if (form.get("intent") === "shopify-order") {
      const o = await orderFromDecision(c.shop, id, c.admin);
      return { ok: `Commande Shopify ${o.draftName ?? ""} créée en brouillon.` };
    }
    if (form.get("intent") === "release") {
      await releaseCredit(c.shop, id);
      return { ok: "Crédit libéré, il revient au solde." };
    }
    if (form.get("intent") === "reconcile") {
      const file = form.get("file");
      if (!(file instanceof File) || !file.size)
        return { error: "Choisissez l'export CSV." };
      const r = await reconcileAccounting(
        c.shop,
        await file.text(),
        c.actor ?? null,
      );
      return {
        ok: `${r.checked} facture${r.checked > 1 ? "s" : ""} comparée${r.checked > 1 ? "s" : ""} à l'export (${r.exportRows} pièces) : ${r.issues ? `${r.issues} écart${r.issues > 1 ? "s" : ""} signalé${r.issues > 1 ? "s" : ""} sur les lignes` : "tout concorde"}.`,
      };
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
      publishStatusAfter(c.shop, c.admin, { decisionId: id });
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
    publishStatusAfter(c.shop, c.admin, { decisionId: id });
    return {
      ok: credit
        ? `Noté comme facturé, crédit parrainage de ${money(credit)} déduit.`
        : "Noté comme facturé.",
    };
  } catch (e) {
    return { error: publicMessage(e, "a-facturer") };
  }
}

const day = (iso: string) =>
  new Date(iso).toLocaleDateString("fr-BE", { timeZone: "Europe/Brussels" });

type Row = Awaited<ReturnType<typeof invoiceQueue>>[number];

/**
 * Constat 39 : réserver le crédit proposé avant d'établir la facture dans la
 * comptabilité ; les autres factures du bureau se recalculent sans lui.
 */
function CreditReservation({ row }: { row: Row }) {
  const f = useFetcher<{ ok?: string; error?: string }>();
  return (
    <f.Form method="post" className="invoice-form invoice-reserve">
      <input type="hidden" name="id" value={row.id} />
      <input type="hidden" name="credit" value={row.referralCredit} />
      {row.creditReserved ? (
        <>
          <span className="muted">
            Crédit de {money(row.referralCredit)} réservé sur cette facture.
          </span>
          <button
            name="intent"
            value="release"
            className="text-button"
            disabled={f.state !== "idle"}
          >
            Libérer
          </button>
        </>
      ) : (
        <button
          name="intent"
          value="reserve"
          className="text-button"
          disabled={f.state !== "idle"}
        >
          Réserver le crédit de {money(row.referralCredit)} avant de facturer
        </button>
      )}
      {f.data?.error && <span className="error">{f.data.error}</span>}
    </f.Form>
  );
}

function InvoiceForm({ row }: { row: Row }) {
  const f = useFetcher<{ ok?: string; error?: string }>();
  const { guard, dialog } = useConfirmation();
  const in30 = new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 10);
  return (
    <>
      <f.Form
        method="post"
        className="invoice-form"
        // Sans retour possible depuis l'écran : on demande confirmation.
        onSubmit={guard({
          title: `Marquer le devis ${row.number} comme facturé ?`,
          detail: [
            "Il quittera la liste « À facturer ».",
            row.referralCredit
              ? `Crédit parrainage déduit : ${money(row.referralCredit)} HTVA. Montant à facturer : ${money(row.billing!.net - row.referralCredit)} HTVA. Le crédit est verrouillé sur cette facture.`
              : "",
          ].join("\n"),
          confirm: "Marquer comme facturé",
        })}
      >
        <input type="hidden" name="id" value={row.id} />
        <input type="hidden" name="credit" value={row.referralCredit} />
        {/* Constat 84 : la pièce comptable, unique, relie la décision à la comptabilité. */}
        <label>
          N° de facture
          <input
            name="invoiceNumber"
            required
            autoCorrect="off"
            spellCheck={false}
            maxLength={60}
            placeholder="F2026-0123"
            autoComplete="off"
          />
        </label>
        <label>
          Échéance
          <input type="date" name="dueDate" defaultValue={in30} required />
        </label>
        <button className="primary" disabled={f.state !== "idle"}>
          {f.state !== "idle" ? "Enregistrement…" : "Marquer comme facturé"}
        </button>
        {f.data?.error && <span className="error">{f.data.error}</span>}
      </f.Form>
      {row.billing?.kind === "architect" &&
        (row.referralCredit > 0 || row.creditReserved) && (
          <CreditReservation row={row} />
        )}
      <CancelOrder row={row} />
      {dialog}
    </>
  );
}

/**
 * Commande d'essai ou faite par erreur (test complet du 14/12/2026) : Mikado
 * Deco l'annule avant facture. Rien ne part chez le client ni chez les
 * fournisseurs ; le devis est archivé, la décision reste au journal.
 */
function CancelOrder({ row }: { row: Row }) {
  const f = useFetcher<{ ok?: string; error?: string }>();
  const { guard, dialog } = useConfirmation();
  return (
    <details className="invoice-cancel">
      <summary>Annuler cette commande (essai ou erreur)</summary>
      <f.Form
        method="post"
        className="invoice-form"
        onSubmit={guard({
          title: `Annuler la commande du devis ${row.number} ?`,
          detail:
            "Elle quitte « À facturer » et le devis est archivé. Rien n'est envoyé au client.",
          confirm: "Annuler la commande",
          cancel: "Garder la commande",
          danger: true,
        })}
      >
        <input type="hidden" name="id" value={row.id} />
        <label>
          Raison
          <input name="reason" required minLength={3} maxLength={500} placeholder="Commande d'essai" />
        </label>
        <button name="intent" value="cancel" disabled={f.state !== "idle"}>
          {f.state !== "idle" ? "Annulation…" : "Annuler la commande"}
        </button>
        {f.data?.error && <span className="error">{f.data.error}</span>}
      </f.Form>
      {/* Seulement pendant la question, le volet est alors ouvert. */}
      {dialog}
    </details>
  );
}

type Order = { status: string; draftId: string | null; draftName: string | null };

/**
 * Audit S1 (15/12/2026) : Mikado Deco crée le brouillon de commande Shopify
 * de la composition acceptée. Rien ne part chez le client ni chez l'architecte.
 */
function ShopifyOrder({ row, order }: { row: Row; order?: Order }) {
  const { shop, connected } = useLoaderData<typeof loader>();
  const { t } = useT();
  const f = useFetcher<{ ok?: string; error?: string }>();
  const [asking, setAsking] = useState(false);
  const busy = f.state !== "idle";
  const send = () => {
    f.submit({ id: String(row.id), intent: "shopify-order" }, { method: "post" });
    setAsking(false);
  };
  if (order?.status === "ordered" && order.draftId)
    return (
      <p className="invoice-shopify">
        {t("Commande Shopify {name}", { name: order.draftName ?? "" })} ·{" "}
        <a
          href={`https://${shop}/admin/draft_orders/${order.draftId.split("/").at(-1)}`}
          target="_blank"
          rel="noreferrer"
        >
          {t("Ouvrir dans Shopify")}
        </a>
      </p>
    );
  const pending = order?.status === "order-creating" || order?.status === "order-uncertain";
  return (
    <div className="invoice-shopify">
      <button
        type="button"
        disabled={busy || !connected}
        aria-busy={busy || undefined}
        onClick={() => (pending ? send() : setAsking(true))}
      >
        {pending ? t("Vérifier dans Shopify") : t("Créer la commande Shopify")}
      </button>
      {!connected && <small className="muted">{t("Boutique non connectée.")}</small>}
      {f.data?.ok && <span className="success">{f.data.ok}</span>}
      {f.data?.error && <span className="error">{f.data.error}</span>}
      {asking && (
        <ConfirmDialog
          title={t("Créer la commande Shopify ?")}
          confirmLabel={t("Créer la commande")}
          busy={busy}
          onConfirm={send}
          onClose={() => setAsking(false)}
        >
          <p>
            {t(
              "Brouillon de commande de {client}, {amount} TVAC, avec les choix acceptés. Le client ne le voit pas ; rien n'est envoyé.",
              { client: row.client, amount: money(row.clientGross) },
            )}
          </p>
        </ConfirmDialog>
      )}
    </div>
  );
}

/** Facture émise : noter le paiement, ou un avoir sur la marchandise. */
function PaymentForms({ row }: { row: Row }) {
  const paid = useFetcher<{ ok?: string; error?: string }>();
  const credit = useFetcher<{ ok?: string; error?: string }>();
  const today = new Date().toISOString().slice(0, 10);
  const { guard, dialog } = useConfirmation();
  const error = paid.data?.error || credit.data?.error;
  return (
    <div className="payment-forms">
      {row.paidAt ? (
        <span className="invoice-paid">Payé le {day(row.paidAt)}</span>
      ) : (
        <paid.Form
          method="post"
          className="invoice-form"
          onSubmit={guard({
            title: `Noter la facture du devis ${row.number} comme payée ?`,
            detail: "La commission de parrainage devient acquise.",
            confirm: "Noter payé",
          })}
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
      {dialog}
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
      {row.balance && <BalanceSteps row={row} />}
    </span>
  );
}

/**
 * Constats 38 et 40 : ordre d'imputation, du montant facturé au solde, et
 * acompte plafonné à ce qui est exigible.
 */
function BalanceSteps({ row }: { row: Row }) {
  const x = row.balance!;
  const steps: [string, string][] = [["Facturé", `${money(x.net)} HTVA`]];
  if (x.creditNotes)
    steps.push(["Avoirs sur la marchandise", `−${money(x.creditNotes)}`]);
  if (x.referral)
    steps.push([
      row.status === "invoiced"
        ? "Crédit parrainage déduit"
        : row.creditReserved
          ? "Crédit parrainage réservé"
          : "Crédit parrainage à déduire",
      `−${money(x.referral)}`,
    ]);
  steps.push([
    row.paidAt ? "Solde, réglé" : "Solde exigible",
    `${money(x.due)} HTVA`,
  ]);
  return (
    <>
      <dl className="invoice-steps">
        {steps.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      {row.deposit && x.deposit !== null && row.status === "signed" && (
        <small>
          Acompte {row.deposit.percent} %
          {row.deposit.small ? " (petit projet)" : ""} : {money(x.deposit)} HTVA
          {x.depositCapped &&
            ` (plafonné au solde, ${money(row.deposit.amount)} avant crédit)`}
          , puis {money(x.afterDeposit)} HTVA
        </small>
      )}
    </>
  );
}

function InvoiceRow({ r }: { r: Row }) {
  const { orders } = useLoaderData<typeof loader>();
  return (
    <li id={`decision-${r.id}`} className={r.late ? "is-late" : undefined}>
      <div className="invoice-what">
        <Link to={`/app/quotes/${r.quoteId}`}>
          {r.number} · {r.project}
        </Link>
        <span className="muted">
          {r.direct ? (
            <>
              {r.firm} · commande directe de {r.client}, sans signature du
              client, le {day(r.acceptedAt)}
            </>
          ) : (
            <>
              {r.firm} · client {r.client} · accepté le {day(r.acceptedAt)}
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
        {(r.status === "signed" || r.status === "invoiced") && (
          <ShopifyOrder row={r} order={orders[r.quoteId]} />
        )}
      </div>
      <Amount row={r} />
      {r.status === "signed" && <InvoiceForm row={r} />}
      {r.status === "invoiced" && (
        <div className="invoice-after">
          <span className="muted">
            Facture {r.invoiceNumber ?? "sans numéro comptable"} · émise par
            Mikado Deco le {day(r.invoicedAt!)}
            {r.dueDate && !r.paidAt && ` · échéance le ${day(r.dueDate)}`}
          </span>
          {r.accountingIssue && (
            <span className="notice">Comptabilité : {r.accountingIssue}</span>
          )}
          <PaymentForms row={r} />
        </div>
      )}
    </li>
  );
}

/** Constat 84 : import contrôlé de l'export comptable, sans écriture.
 *  Un seul bouton du design system : le choix du fichier lance la
 *  comparaison (Cyril, 12/12/2026 : plus de « Choisir un fichier » natif,
 *  comme le logo du bureau le 04/12). */
function ReconcileForm() {
  const f = useFetcher<{ ok?: string; error?: string }>();
  const busy = f.state !== "idle";
  return (
    <f.Form
      method="post"
      encType="multipart/form-data"
      className="invoice-form invoice-reconcile"
    >
      <input type="hidden" name="intent" value="reconcile" />
      <span className="invoice-reconcile-title">
        Rapprocher avec l’export comptable
      </span>
      <label className={`button${busy ? " is-busy" : ""}`}>
        {busy ? "Comparaison…" : "Choisir l’export CSV"}
        <input
          className="visually-hidden"
          type="file"
          name="file"
          accept=".csv,text/csv"
          required
          disabled={busy}
          onChange={(e) => {
            const input = e.currentTarget;
            if (input.files?.length) f.submit(input.form);
            input.value = "";
          }}
        />
      </label>
      <small className="muted">
        Le choix du fichier lance la comparaison. Colonnes lues : numéro,
        montant HTVA, statut, statut de paiement. Rien n’est modifié : les
        écarts s’affichent sur chaque facture.
      </small>
      {f.data?.ok && <span className="success">{f.data.ok}</span>}
      {f.data?.error && <span className="error">{f.data.error}</span>}
    </f.Form>
  );
}

export default function ToInvoice() {
  const { groups, q, found } = useLoaderData<typeof loader>();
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
      <section className="list-card invoice-tools">
        <Form method="get" className="invoice-form" role="search">
          <label>
            Retrouver une facture émise
            <input
              name="q"
              type="search"
              defaultValue={q}
              placeholder="N° de facture, devis, projet ou bureau"
            />
          </label>
          <button>Rechercher</button>
        </Form>
        <ReconcileForm />
      </section>
      {found && (
        <section className="list-card invoice-group">
          <div className="invoice-group-head">
            <h2>
              Résultats pour « {q} »{" "}
              <span className="muted">· {found.items.length}{found.more ? "+" : ""}</span>
            </h2>
            <p className="muted">
              Toutes les factures émises, payées ou non, quelle que soit leur
              date.
            </p>
          </div>
          {found.items.length ? (
            <ul className="invoice-list">
              {found.items.map((r) => (
                <InvoiceRow key={r.id} r={r} />
              ))}
            </ul>
          ) : (
            <p className="muted invoice-empty">
              Aucune facture émise ne correspond.
            </p>
          )}
          <VoirPlus page={found} />
        </section>
      )}
      {groups.map((g) => (
        <section key={g.key} className="list-card invoice-group">
          <div className="invoice-group-head">
            <h2>
              {g.title} <span className="muted">· {g.page.total}</span>
            </h2>
            {g.help && <p className="muted">{g.help}</p>}
          </div>
          {g.page.items.length === 0 ? (
            <p className="muted invoice-empty">Rien pour l’instant.</p>
          ) : (
            <ul className="invoice-list">
              {g.page.items.map((r) => (
                <InvoiceRow key={r.id} r={r} />
              ))}
            </ul>
          )}
          <VoirPlus page={g.page} />
        </section>
      ))}
    </main>
  );
}
