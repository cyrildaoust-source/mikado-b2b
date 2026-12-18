import { DAY, readKpiPeriod } from "../domain/trend";
import { Disclosure } from "../components/Disclosure";
import { Modal } from "../components/quote/Modal";
import { Champ } from "../components/form/Champ";
import { DialogError } from "../components/ui/DialogError";
import { DialogFooter } from "../components/ui/dialog";
import { ArrowDown, ArrowUp, ArrowUpDown, Ellipsis, LoaderCircle, Search } from "lucide-react";
import { lazy, Suspense, useEffect, useId, useRef, useState } from "react";
import {
  Form,
  Link,
  useFetcher,
  useLoaderData,
  useNavigation,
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
} from "../services/decision.server";
import { readForm } from "../services/form.server";
import { releaseCredit, reserveCredit } from "../services/referral.server";
import { reconcileAccounting } from "../services/accounting.server";
import { money } from "../domain/format";
import { pageTitle } from "../domain/brand";
import { publicMessage } from "../services/errors.server";
import {
  decisionOrders,
  orderFromDecision,
} from "../services/conversion.server";
import { publishStatusAfter } from "../services/program-status.server";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import { useT } from "../i18n/react";
import { useConfirmation } from "../components/Confirmation";
import { useAideCourte } from "../components/useAideCourte";
import { voirPlus } from "../lib/voir-plus";
import { VoirPlus } from "../components/VoirPlus";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";

export const meta = () => [{ title: pageTitle("À facturer") }];

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  requireAdmin(c);
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") || "").trim().slice(0, 100);
  const period = url.searchParams.has("facture")
    ? readKpiPeriod(url.searchParams.get("facture"))
    : null;
  const sort = url.searchParams.get("tri") === "montant" ? "montant" : "date";
  const direction = url.searchParams.get("ordre") === "asc" ? "asc" : "desc";
  const factor = direction === "asc" ? 1 : -1;
  const rows = await invoiceQueue(
    c.shop,
    q,
    null,
    period ? new Date(Date.now() - period * DAY) : undefined,
  );
  rows.sort((a, b) => {
    if (sort === "montant") {
      const byNet = invoiceAmount(a) - invoiceAmount(b);
      if (byNet) return factor * byNet;
    }
    return (
      factor *
        (a.invoicedAt ?? a.acceptedAt).localeCompare(
          b.invoicedAt ?? b.acceptedAt,
        ) || b.id - a.id
    );
  });
  // Chaque groupe montre 25 lignes, « Voir plus » pour les suivantes
  // (14/12/2026) ; le compte du titre porte sur tout le groupe.
  const group = (
    key: string,
    page: string,
    title: string,
    of: typeof rows,
  ) => ({
    key,
    title,

    // Lien d'un e-mail (`?dossier=12#decision-12`) : la tranche du dossier est là.
    page: voirPlus(url, page).cut(of, of.length, (r) => r.id === focus),
  });
  const project = Number(url.searchParams.get("projet"));
  const focus =
    Number(url.searchParams.get("dossier")) ||
    rows.find((r) => r.quoteId === project && r.status === "signed")?.id;
  const results = voirPlus(url, "resultats");
  const found = q || period ? rows : null;
  const orders = await decisionOrders(rows.map((r) => r.quoteId));
  return {
    groups: [
      group(
        "signed",
        "a-facturer",
        "À facturer",
        rows.filter((r) => r.status === "signed"),
      ),
      group(
        "accepted",
        "contresignature",
        "En attente de contresignature",
        rows.filter((r) => r.status === "accepted"),
      ),
      group(
        "invoiced",
        "impayes",
        "À encaisser",
        rows.filter((r) => r.status === "invoiced" && !r.paidAt),
      ),
      group(
        "paid",
        "payes",
        "Payés · 30 jours",
        rows.filter((r) => r.status === "invoiced" && r.paidAt),
      ),
    ],
    // Constat 40 : une facture payée depuis longtemps se retrouve pour un avoir.
    q,
    sort,
    direction,
    period,
    found: found ? results.cut(found, found.length) : null,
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
      await cancelSignedDecision(
        c.shop,
        id,
        c.user?.id ?? null,
        String(form.get("reason") || ""),
      );
      return { ok: "Commande annulée : le devis est archivé." };
    }
    if (form.get("intent") === "shopify-order") {
      const o = await orderFromDecision(c.shop, id, c.admin);
      return {
        ok: `Commande Shopify ${o.draftName ?? ""} créée en brouillon.`,
      };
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

// Le témoin de traitement ne doit pas pousser le libellé ou le bouton voisin.
const processingButton =
  "relative max-w-full px-6 aria-busy:before:absolute aria-busy:before:left-2 aria-busy:before:mr-0";
const invoiceFields =
  "invoice-form grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_var(--taille-220)] [&>label]:grid-cols-1 [&>p]:col-span-full";

function CreditReservation({ row }: { row: Row }) {
  const f = useFetcher<{ ok?: string; error?: string }>();
  const { guard, dialog } = useConfirmation();
  return (
    <>
      {dialog}
      <f.Form
        method="post"
        className="invoice-form invoice-reserve grid min-w-0 grid-cols-1"
        onSubmit={guard({
          title: row.creditReserved
            ? "Libérer le crédit ?"
            : "Réserver le crédit ?",
          detail: money(row.referralCredit),
          confirm: row.creditReserved ? "Libérer" : "Réserver",
        })}
      >
        <input type="hidden" name="id" value={row.id} />
        <input type="hidden" name="credit" value={row.referralCredit} />
        {row.creditReserved ? (
          <>
            <span className="muted">
              Crédit de {money(row.referralCredit)} réservé sur cette facture.
            </span>
            <Button
              variant="link"
              name="intent"
              value="release"
              disabled={f.state !== "idle"}
            >
              Libérer
            </Button>
          </>
        ) : (
          <Button
            variant="link"
            name="intent"
            value="reserve"
            disabled={f.state !== "idle"}
          >
            Réserver le crédit de {money(row.referralCredit)} avant de facturer
          </Button>
        )}
        {f.state === "idle" && f.data?.error && <DialogError>{f.data.error}</DialogError>}
      </f.Form>
    </>
  );
}

function invoiceAmount(row: Row) {
  return row.billing && Number.isFinite(row.billing.net)
    ? row.billing.net
    : row.clientNet;
}

function InvoiceForm({ row }: { row: Row }) {
  const f = useFetcher<{ ok?: string; error?: string }>();
  const formId = useId();
  const [open, setOpen] = useState(false);
  const busy = f.state !== "idle";
  const close = () => {
    if (!busy) setOpen(false);
  };
  const in30 = new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 10);
  return (
    <>
      <Button type="button" aria-label={`Facturer ${row.number}`} onClick={() => setOpen(true)}>
        Facturer
      </Button>
      {open && (
        <Modal
          title={`Facturer ${row.number}`}
          stable="md"
          className="sm:max-w-md"
          onClose={close}
          footer={
            <DialogFooter className="border-t pt-3">
              <Button variant="ghost" type="button" onClick={close} disabled={busy}>
                Annuler
              </Button>
              <Button
                type="submit"
                form={formId}
                disabled={busy}
                aria-busy={busy || undefined}
                className={processingButton}
              >
                Marquer facturé
              </Button>
            </DialogFooter>
          }
        >
          <f.Form id={formId} method="post" className="grid min-w-0 grid-cols-1 gap-4 wrap-anywhere">
            <input type="hidden" name="id" value={row.id} />
            <input type="hidden" name="credit" value={row.referralCredit} />
            <div className="min-w-0 wrap-anywhere">
              <span className="text-sm font-medium">
                {money(invoiceAmount(row) - row.referralCredit)} HTVA
              </span>
              <span className="block text-xs text-muted-foreground">
                {row.project} · {row.client}
              </span>
            </div>
            {row.referralCredit > 0 && (
              <span>
                Crédit déduit et verrouillé · {money(row.referralCredit)}
              </span>
            )}
            <Champ label="N° de facture" requis>
              <Input
                name="invoiceNumber"
                required
                autoCorrect="off"
                spellCheck={false}
                maxLength={60}
                placeholder="F2026-0123"
                autoComplete="off"
              />
            </Champ>
            <Champ label="Échéance" requis>
              <Input type="date" name="dueDate" defaultValue={in30} required />
            </Champ>
            {!busy && f.data?.error && <DialogError>{f.data.error}</DialogError>}
          </f.Form>
        </Modal>
      )}
    </>
  );
}

function CancelOrder({ row }: { row: Row }) {
  const f = useFetcher<{ ok?: string; error?: string }>();
  const { guard, dialog } = useConfirmation();
  return (
    <Disclosure title="Annuler la commande">
      <f.Form
        method="post"
        className={invoiceFields}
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
          <Input
            name="reason"
            required
            minLength={3}
            maxLength={500}
            placeholder="Commande d'essai"
          />
        </label>
        <Button
          variant="destructive"
          name="intent"
          value="cancel"
          disabled={f.state !== "idle"}
          aria-busy={f.state !== "idle" || undefined}
          className={processingButton}
        >
          Annuler la commande
        </Button>
        {f.state === "idle" && f.data?.error && <DialogError>{f.data.error}</DialogError>}
      </f.Form>
      {dialog}
    </Disclosure>
  );
}

type Order = {
  status: string;
  draftId: string | null;
  draftName: string | null;
};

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
    f.submit(
      { id: String(row.id), intent: "shopify-order" },
      { method: "post" },
    );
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
  const pending =
    order?.status === "order-creating" || order?.status === "order-uncertain";
  return (
    <div className="invoice-shopify min-w-0 max-w-full">
      <Button
        variant="secondary"
        type="button"
        disabled={busy || !connected}
        aria-busy={busy || undefined}
        className={processingButton}
        onClick={() => (pending ? send() : setAsking(true))}
      >
        {pending ? t("Vérifier dans Shopify") : t("Créer la commande Shopify")}
      </Button>
      {!connected && (
        <small className="muted">{t("Boutique non connectée.")}</small>
      )}
      {f.data?.ok && <span role="status" className="success">{f.data.ok}</span>}
      {!busy && f.data?.error && <DialogError>{f.data.error}</DialogError>}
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
    <div className="payment-forms grid-cols-1 justify-items-stretch gap-3">
      {row.paidAt ? (
        <span className="invoice-paid">Payé le {day(row.paidAt)}</span>
      ) : (
        <paid.Form
          method="post"
          className={invoiceFields}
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
            <Input
              type="date"
              name="paidOn"
              defaultValue={today}
              max={today}
              required
            />
          </label>
          <Button variant="secondary" disabled={paid.state !== "idle"}>
            Noter payé
          </Button>
        </paid.Form>
      )}
      {row.billing?.kind === "architect" && (
        <Disclosure
          title={
            row.credited > 0
              ? `Avoirs · ${money(row.credited)} HTVA`
              : "Noter un avoir"
          }
        >
          <credit.Form
            method="post"
            className={invoiceFields}
            onSubmit={guard({
              title: `Confirmer l’avoir sur ${row.number} ?`,
              confirm: "Ajouter l’avoir",
            })}
          >
            <input type="hidden" name="id" value={row.id} />
            <input type="hidden" name="intent" value="credit" />
            <label>
              Marchandise HTVA au prix pro, en €
              <Input
                name="amount"
                inputMode="decimal"
                required
                placeholder="0,00"
              />
            </label>
            <Button variant="secondary" disabled={credit.state !== "idle"}>
              Ajouter l’avoir
            </Button>
          </credit.Form>
        </Disclosure>
      )}
      {paid.state === "idle" && credit.state === "idle" && error && <DialogError>{error}</DialogError>}
      {dialog}
    </div>
  );
}

function Amount({ row }: { row: Row }) {
  const b = row.billing;
  if (!b || !Number.isFinite(b.net))
    return <p>Montant client · {money(row.clientNet)} HTVA</p>;
  const gross = b.gross ?? (b.kind === "direct" ? row.clientGross : null);
  return (
    <>
      <dl className="grid gap-2 text-sm">
        {b.kind === "architect" &&
          b.merchandisePublic != null &&
          b.merchandisePro != null && (
            <>
              <div className="flex flex-wrap justify-between gap-2">
                <dt>Prix public</dt>
                <dd>{money(b.merchandisePublic)}</dd>
              </div>
              <div className="flex flex-wrap justify-between gap-2">
                <dt>
                  Prix pro {b.discount ? `· −${b.discount} %` : ""}{" "}
                  {b.className}
                </dt>
                <dd>{money(b.merchandisePro)}</dd>
              </div>
              {b.delivery != null && b.delivery > 0 && (
                <div className="flex flex-wrap justify-between gap-2">
                  <dt>
                    Livraison{" "}
                    {b.deliveryPercent ? `· ${b.deliveryPercent} %` : ""}
                  </dt>
                  <dd>{money(b.delivery)}</dd>
                </div>
              )}
            </>
          )}
        <div className="flex flex-wrap justify-between gap-2">
          <dt>Total HTVA</dt>
          <dd>{money(b.net)}</dd>
        </div>
        {gross !== null && (
          <div className="flex flex-wrap justify-between gap-2">
            <dt>Total TVAC</dt>
            <dd>{money(gross)}</dd>
          </div>
        )}
      </dl>
      {row.balance && <BalanceSteps row={row} />}
    </>
  );
}

function BalanceSteps({ row }: { row: Row }) {
  const x = row.balance!;
  const steps: [string, string][] = [];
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
  if (steps.length)
    steps.push([
      row.status === "signed"
        ? "À facturer"
        : row.paidAt
          ? "Payé"
          : "Solde exigible",
      `${money(x.due)} HTVA`,
    ]);
  if (
    !steps.length &&
    !(row.deposit && x.deposit !== null && row.status === "signed")
  )
    return null;
  return (
    <>
      {steps.length > 0 && (
        <dl className="invoice-steps">
          {steps.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      )}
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

const DetailsButton = lazy(() => import("../components/InvoiceDetailsButton"));

function InvoiceRow({ r }: { r: Row }) {
  const { orders } = useLoaderData<typeof loader>();
  const [open, setOpen] = useState(false);
  const details = { "aria-label": `Détail de ${r.number}`, onClick: () => setOpen(true) };
  const paid = !!r.paidAt;
  const status = r.late
    ? "En retard"
    : r.status === "accepted"
      ? "À contresigner"
      : r.status === "signed"
        ? r.direct
          ? "Commande directe"
          : "Contresigné"
        : paid
          ? "Payé"
          : "Facturé";
  return (
    <li
      id={`decision-${r.id}`}
      className="billing-row"
      data-late={r.late || undefined}
    >
      <div
        id={r.status === "signed" ? `projet-${r.quoteId}` : undefined}
        className="min-w-0 wrap-anywhere"
      >
        <Link className="block max-w-(--mesure) font-medium" to={`/app/quotes/${r.quoteId}`}>
          {r.number} · {r.project}
        </Link>
        <span className="block max-w-(--mesure) text-xs text-muted-foreground">
          {r.firm} · {r.client}
        </span>
        {r.invoiceNumber && (
          <span className="block text-xs">{r.invoiceNumber}</span>
        )}
        {r.accountingIssue && (
          <span className="notice">{r.accountingIssue}</span>
        )}
      </div>
      <time className="text-xs text-muted-foreground">
        {day(r.invoicedAt ?? r.acceptedAt)}
      </time>
      <span className="text-sm font-medium">
        {money(invoiceAmount(r))}
        {!r.billing && (
          <small className="block text-muted-foreground">Client</small>
        )}
      </span>
      <div className="min-w-0 text-xs">
        {status}
        {r.late && (
          <span className="block text-destructive">
            Depuis le {day(r.deadline)}
          </span>
        )}
        {r.dueDate && !paid && (
          <span className="block">Échéance {day(r.dueDate)}</span>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        {r.status === "signed" && <InvoiceForm row={r} />}
        {r.status === "invoiced" && !paid && (
          <Button variant="secondary" aria-label={`Noter payé · ${r.invoiceNumber || r.number}`} onClick={() => setOpen(true)}>
            Noter payé
          </Button>
        )}
        <Suspense fallback={
          <Button type="button" variant="ghost" size="icon" {...details}>
            <Ellipsis aria-hidden />
          </Button>
        }>
          <DetailsButton {...details} />
        </Suspense>
      </div>
      {open && (
        <Modal
          title={`Détail de ${r.number}`}
          onClose={() => setOpen(false)}
          stable={r.status === "accepted" ? "sm" : "lg"}
        >
          <div className="grid min-w-0 grid-cols-1 gap-3 wrap-anywhere">
            <strong>{r.project}</strong>
            <small>
              {r.firm} · {r.client} · {r.direct ? "Commandé" : "Accepté"} le{" "}
              {day(r.acceptedAt)}
              {r.architectSignedAt &&
                ` · contresigné le ${day(r.architectSignedAt)}`}
            </small>
            <Amount row={r} />
            {r.status === "invoiced" && (
              <>
                <span>
                  Facture {r.invoiceNumber} du {day(r.invoicedAt!)}
                </span>
                <PaymentForms row={r} />
              </>
            )}
            {r.status !== "accepted" && (
              <ShopifyOrder row={r} order={orders[r.quoteId]} />
            )}
            {r.status === "signed" && (
              <>
                {r.billing?.kind === "architect" &&
                  (r.referralCredit > 0 || r.creditReserved) && (
                    <CreditReservation row={r} />
                  )}
                <CancelOrder row={r} />
              </>
            )}
          </div>
        </Modal>
      )}
    </li>
  );
}

function InvoiceList({ rows }: { rows: Row[] }) {
  const { q, sort, direction, period } = useLoaderData<typeof loader>();
  const nav = useNavigation();
  const pending =
    nav.location?.pathname === "/app/a-facturer"
      ? new URLSearchParams(nav.location.search)
      : null;
  function sortBy(field: string, label: string) {
    const active = (pending?.get("tri") ?? sort) === field;
    const Icon = active
      ? direction === "asc"
        ? ArrowUp
        : ArrowDown
      : ArrowUpDown;
    const next =
      active && (pending?.get("ordre") ?? direction) === "desc"
        ? "asc"
        : "desc";
    const term = pending?.get("q") ?? q;
    return (
      <Link
        className="inline-flex items-center gap-1"
        to={{
          search: new URLSearchParams({
            ...(term ? { q: term } : {}),
            ...(period ? { facture: String(period) } : {}),
            tri: field,
            ordre: next,
          }).toString(),
        }}
        preventScrollReset
        aria-label={`Trier par ${label} · ${next === "asc" ? "croissant" : "décroissant"}`}
      >
        {label}
        <Icon aria-hidden className="size-3" />
      </Link>
    );
  }
  return (
    <>
      <div className="billing-row billing-labels">
        <span>Projet</span>
        {sortBy("date", "Date")}
        {sortBy("montant", "Montant HTVA")}
        <span>Statut</span>
      </div>
      <ul className="m-0 list-none p-0">
        {rows.map((r) => (
          <InvoiceRow key={r.id} r={r} />
        ))}
      </ul>
    </>
  );
}

function ReconcileDialog({ onClose }: { onClose: () => void }) {
  const f = useFetcher<{ ok?: string; error?: string }>();
  const busy = f.state !== "idle";
  return (
    <Modal
      title="Comparer un CSV"
      stable="sm"
      className="sm:max-w-md"
      onClose={onClose}
      footer={
        <DialogFooter className="border-t pt-3">
          <f.Form
            method="post"
            encType="multipart/form-data"
            className="invoice-form invoice-reconcile min-w-0 sm:w-(--taille-220)"
          >
            <input type="hidden" name="intent" value="reconcile" />
            <label className={`button w-full min-h-touch whitespace-normal ${busy ? "is-busy" : ""}`}>
              Choisir l’export CSV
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
          </f.Form>
        </DialogFooter>
      }
    >
      <span className="invoice-reconcile-title">
        Rapprocher avec l’export comptable
      </span>
      <small className="muted">
        Numéro, montant HTVA, statut et paiement. Les écarts seront signalés
        sans modifier les factures.
      </small>
      {busy && <span role="status">Comparaison…</span>}
      {!busy && f.data?.ok && <span role="status" className="success wrap-anywhere">{f.data.ok}</span>}
      {!busy && f.data?.error && <DialogError>{f.data.error}</DialogError>}
    </Modal>
  );
}

export default function ToInvoice() {
  const { groups, q, found, period, sort, direction } =
    useLoaderData<typeof loader>();
  const nav = useNavigation();
  const loading =
    nav.state === "loading" && nav.location?.pathname === "/app/a-facturer";
  const next = loading ? new URLSearchParams(nav.location.search) : null;
  const [importing, setImporting] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const hint = "Facture, projet ou client";
  useAideCourte(search, [hint, "Rechercher…"]);
  // Le retour arrière et « Effacer » mettent à jour le champ sans lui retirer le focus.
  useEffect(() => {
    if (search.current) search.current.value = q;
  }, [q]);
  const sections = found
    ? [
        {
          key: "results",
          title: period ? `Facturé sur ${period} jours` : "Résultats",
          page: found,
        },
      ]
    : groups.filter((g) => g.page.total);
  return (
    <main className="workspace admin-panel" aria-busy={loading}>
      <header className="list-header">
        <h1>À facturer</h1>
        <Button
          type="button"
          variant="secondary"
          onClick={() => setImporting(true)}
        >
          Comparer un CSV
        </Button>
      </header>
      {importing && <ReconcileDialog onClose={() => setImporting(false)} />}
      <Form
        method="get"
        role="search"
        className="flex max-w-md flex-wrap items-center gap-2"
      >
        <input type="hidden" name="tri" value={next?.get("tri") ?? sort} />
        <input
          type="hidden"
          name="ordre"
          value={next?.get("ordre") ?? direction}
        />
        {period && <input type="hidden" name="facture" value={period} />}
        <Input
          ref={search}
          className="flex-1 basis-36"
          aria-label="Rechercher une facture, un projet ou un client"
          name="q"
          type="search"
          defaultValue={q}
          maxLength={100}
          placeholder={hint}
        />
        <Button type="submit" variant="secondary" size="icon" aria-label="Rechercher" aria-busy={loading}>
          {loading ? <LoaderCircle aria-hidden className="motion-safe:animate-spin" /> : <Search aria-hidden />}
        </Button>
        {(q || period) && (
          <Link to={`?tri=${sort}&ordre=${direction}`}>Effacer</Link>
        )}
        <span role="status" className="sr-only">
          {loading ? "Recherche…" : found && `Résultats · ${found.total ?? found.items.length}`}
        </span>
      </Form>
      {!sections.length && <p className="mt-4">Rien à facturer.</p>}
      {sections.map((g) => (
        <section key={g.key} id={g.key} className="my-7 min-w-0">
          <h2 className="mb-3">
            {g.title} <small>{g.page.total ?? g.page.items.length}</small>
          </h2>
          {g.page.items.length ? (
            <InvoiceList rows={g.page.items} />
          ) : (
            <p>Aucune facture trouvée.</p>
          )}
          <VoirPlus page={g.page} />
        </section>
      ))}
    </main>
  );
}
