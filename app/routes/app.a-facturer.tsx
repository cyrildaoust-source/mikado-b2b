import { SearchField } from "~/components/ui/search-field";
import { Count } from "~/components/ui/count";
import { DateListe } from "~/components/DateListe";
import { dateFiche } from "~/lib/dates";
import { StatusBadge } from "~/components/StatusBadge";
import { KpiCard, KpiGrid } from "~/components/ui/kpi-card";
import { FormField } from "~/components/ui/form-field";
import { DateInput } from "~/components/ui/date-input";
// Contrat (constat 1, 14/12/2026) : chaque ligne porte `odoo` (n°, échéance, état, restant dû et avoirs en centimes, lus dans Odoo) ou null ;
// `odooAvailable` faux (démo, Odoo absent ou en panne) : la saisie à la main (intents par défaut, paid, credit) reste derrière « Saisir à la main ».
// `odooCreate` dit si « Créer la facture dans Odoo » (intent odoo-create) peut aboutir : live, simulation (démo) ou disabled.
//
// Relecture du 14/12/2026 (défauts 4, 41 à 47, 49) : bandeau de trois totaux
// qui filtrent la file (W2 Midday), une seule table à en-tête collant et
// sections en intertitres, « Payés (30 j) » replié, détail dans un tiroir
// latéral avec la frise Accepté → Contresigné → Facturé → Payé (W4 Midday,
// M3 On), sélection et « Facturer la sélection » (W2 Outseta).
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Form,
  Link,
  useFetcher,
  useLoaderData,
  useSubmit,
  useSearchParams,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
  type ShouldRevalidateFunctionArgs,
} from "react-router";
import { ChevronRightIcon, MoreHorizontalIcon, SearchX } from "lucide-react";
import { EmptyState } from "~/components/ui/empty";
import { toast } from "sonner";
import { context, requireAdmin } from "../services/context.server";
import {
  addCredit,
  cancelSignedDecision,
  invoiceQueue,
  markInvoiced,
  markPaid,
  remindOverdue,
  usedInvoiceNumbers,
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
import { nextInvoiceNumbers } from "../domain/invoice-number";
import { invoiceMatches } from "../domain/invoice-search";
import { publicMessage } from "../services/errors.server";
import { Modal } from "../components/quote/Modal";
import { ConfirmAction, useConfirm } from "../components/ui/ConfirmAction";
import { primaryAction } from "../domain/fiche-devis";
import { Tooltip, TooltipContent, TooltipTrigger } from "~/components/ui/tooltip";
import { useUndoAfter } from "../components/ui/undo";
import { SortHeader, SortSheet, onlySortChanged, sortRows, useSort, type Sort } from "../components/lists/Sort";
import { InvoiceNumber } from "../components/orders/InvoiceNumber";
import { Steps, type Step } from "../components/orders/Steps";
import { useNarrow } from "../components/orders/useNarrow";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Checkbox } from "~/components/ui/checkbox";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "~/components/ui/collapsible";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "~/components/ui/sheet";
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table";
import { cn } from "~/lib/utils";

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
  // La recherche filtre la file affichée (relecture 6, défaut 1). Constat 40 :
  // une facture plus ancienne que la file (payée depuis plus de 30 jours) se
  // retrouve aussi, pour un avoir, dans une section à part.
  const inQueue = new Set(rows.map((r) => r.id));
  if (q) rows = rows.filter((r) => invoiceMatches(r, q));
  const found = q ? (await invoiceQueue(c.shop, q)).filter((r) => !inQueue.has(r.id)) : null;
  const more = found?.filter((r) => !read.byDecision.has(r.id)) ?? [];
  const extra = read.available && more.length
    ? (await readOdooInvoices(c.shop, more)).byDecision
    : new Map();
  const withOdoo = <T extends { id: number }>(r: T) => ({
    ...r,
    odoo: read.byDecision.get(r.id) ?? extra.get(r.id) ?? null,
  });
  // Défaut 49 : numéros proposés à la suite de la séquence réelle.
  const toInvoice = rows.filter((r) => r.status === "signed").length;
  const numbers = nextInvoiceNumbers(
    await usedInvoiceNumbers(c.shop),
    Math.max(1, toInvoice),
    new Date().getFullYear(),
  );
  return {
    rows: rows.map(withOdoo),
    q,
    found: found?.map(withOdoo) ?? null,
    odooAvailable: read.available,
    odooCreate: billingMode(c.shop),
    numbers,
    today: new Date().toISOString().slice(0, 10),
  };
}

/** « Facturer la sélection » : chaque ligne avec son numéro, une échéance commune. */
async function invoiceMany(shop: string, adminId: number | null, form: FormData) {
  const ids = form.getAll("ids").map(Number).filter(Number.isSafeInteger);
  if (!ids.length) throw Error("Aucune commande choisie.");
  const due = String(form.get("dueDate") || "");
  let done = 0;
  for (const id of ids) {
    try {
      await markInvoiced(
        shop,
        id,
        adminId,
        due,
        Number(form.get(`credit-${id}`) || 0),
        String(form.get(`invoiceNumber-${id}`) || ""),
      );
      done++;
    } catch (e) {
      const prefix = done ? `${done} commande${done > 1 ? "s" : ""} notée${done > 1 ? "s" : ""} facturée${done > 1 ? "s" : ""}, puis : ` : "";
      throw Error(`${prefix}${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return done;
}

export async function action({ request }: ActionFunctionArgs) {
  const c = await context(request);
  requireAdmin(c);
  const form = await readForm(request);
  const id = Number(form.get("id"));
  try {
    if (form.get("intent") === "invoice-many") {
      const n = await invoiceMany(c.shop, c.user?.id ?? null, form);
      return { ok: n > 1 ? `${n} commandes notées facturées.` : "Noté comme facturé." };
    }
    if (form.get("intent") === "odoo-create-many") {
      const ids = form.getAll("ids").map(Number).filter(Number.isSafeInteger);
      for (const one of ids) await requestOdooInvoice(c.shop, one, c.actor ?? null, false);
      return { ok: `${ids.length} brouillon${ids.length > 1 ? "s" : ""} Odoo demandé${ids.length > 1 ? "s" : ""}.` };
    }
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

/** Changer de tri ou de filtre ne relit pas la file : elle se trie à l'écran. */
export function shouldRevalidate(args: ShouldRevalidateFunctionArgs) {
  if (onlySortChanged(args)) return false;
  const { currentUrl, nextUrl, formMethod } = args;
  if (!formMethod && currentUrl.pathname === nextUrl.pathname) {
    const strip = (u: URL) => {
      const p = new URLSearchParams(u.search);
      p.delete("etat");
      p.delete("tri");
      p.sort();
      return p.toString();
    };
    if (strip(currentUrl) === strip(nextUrl)) return false;
  }
  return args.defaultShouldRevalidate;
}

type Row = Awaited<ReturnType<typeof invoiceQueue>>[number] & { odoo?: { number: string | null } | null };
type Done = (message: string) => void;

/**
 * Deux bases de prix, jamais sous le même libellé (relecture 3, défaut 1) :
 * « À facturer HTVA » (la facture : prix pro à l'architecte, ou prix public
 * au client en commande directe), connu dès la contresignature, et « Prix
 * public HTVA » (ce que paie le client). Avant la contresignature, seul le
 * prix public existe.
 */
const amountOf = (r: Row) => r.billing?.net ?? r.clientNet;
/** Montant à facturer, null tant que le devis n'est pas contresigné. */
const billedOf = (r: Row) => r.billing?.net ?? null;
const BILLED = "À facturer HTVA";
/** Une facture émise : « Facturé HTVA / TVAC », plus « À facturer » (relecture 6, défaut 6). */
const billedLabel = (r: Row, base: "HTVA" | "TVAC") =>
  `${r.status === "invoiced" ? "Facturé" : "À facturer"} ${base}`;
const PUBLIC = "Prix public HTVA";
/** Montant TVAC, quand il est connu. */
const grossOf = (r: Row) => r.billing?.gross ?? (r.billing?.kind === "architect" ? null : r.clientGross);
/** Date de l'étape où en est la ligne. */
function dateOf(r: Row) {
  if (r.paidAt) return r.paidAt;
  if (r.status === "invoiced" && r.invoicedAt) return r.invoicedAt;
  return r.architectSignedAt ?? r.acceptedAt;
}
const invoiceNumberOf = (r: Row) => r.odoo?.number ?? r.invoiceNumber ?? null;
/** Ce qui reste dû HTVA : le solde après avoirs et crédit, ou le montant facturé. */
const dueOf = (r: Row) => r.balance?.due ?? amountOf(r);
/**
 * Ce que Mikado Deco encaisse, TVAC (relecture 4, défaut 17) : le TVAC figé à la
 * contresignature ; après un avoir ou un crédit de parrainage, la même TVA
 * appliquée au solde HTVA. Null si la facture n'a pas de TVAC connu.
 */
function grossDueOf(r: Row) {
  const gross = grossOf(r);
  const net = r.billing?.net ?? r.clientNet;
  if (gross === null || net <= 0) return null;
  const due = dueOf(r);
  return due === net ? gross : Math.round((due * gross) / net);
}
/**
 * Échéance relative (W2 Midday, relecture 4) : « dans 17 j », « aujourd'hui »,
 * « en retard de 3 j » ; proche sous 7 jours.
 */
function dueIn(dueDate: string, today: string) {
  const days = Math.round((Date.parse(dueDate.slice(0, 10)) - Date.parse(today)) / 86400_000);
  if (days < 0) return { text: `en retard de ${-days} j`, tone: "late" as const };
  if (days === 0) return { text: "échéance aujourd'hui", tone: "soon" as const };
  return { text: `dans ${days} j`, tone: days <= 7 ? ("soon" as const) : ("ok" as const) };
}
const overdue = (r: Row, today: string) => r.status === "invoiced" && !r.paidAt && !!r.dueDate && r.dueDate.slice(0, 10) < today;

/**
 * Relance d'une contresignature en retard (relecture 2, défaut 16) : la même
 * règle et le même e-mail que l'en-tête de la fiche devis (primaryAction de
 * domain/fiche-devis.ts) ; la messagerie de l'équipe s'ouvre, rien ne part seul.
 */
const canRemind = (r: Row) =>
  primaryAction({
    status: "accepted",
    pdfReady: true,
    admin: true,
    ownerEmail: r.ownerEmail,
    decision: { status: r.status, direct: r.direct, late: r.late, paidAt: r.paidAt },
  }) === "remind";
const remindHref = (r: Row) =>
  `mailto:${r.ownerEmail}?subject=${encodeURIComponent(`Contresignature du devis ${r.number}`)}`;
const remindCopy = (r: Row) => ({
  title: `Relancer l'architecte de ${r.number} ?`,
  description: `Votre messagerie s'ouvre sur un e-mail à ${r.firm} (${r.ownerEmail}).`,
  confirmLabel: "Écrire l'e-mail",
});
function remind(r: Row) {
  window.location.href = remindHref(r);
  toast.success(`E-mail de relance ouvert pour ${r.number}`);
}

/** « Relancer » : bouton de la ligne ou du tiroir, avec confirmation. */
function RemindButton({ r, primary = false }: { r: Row; primary?: boolean }) {
  return (
    <ConfirmAction
      {...remindCopy(r)}
      variant={primary ? "default" : "outline"}
      size={primary ? "default" : "sm"}
      onConfirm={() => remind(r)}
    >
      {primary ? "Relancer l'architecte" : "Relancer"}
    </ConfirmAction>
  );
}

/** Fenêtre d'une action : le message de réussite part en toast. */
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
    <f.Form method="post" className="flex flex-wrap items-center gap-x-2 text-sm">
      <input type="hidden" name="id" value={row.id} />
      <input type="hidden" name="credit" value={row.referralCredit} />
      {row.creditReserved ? (
        <>
          <span className="text-muted-foreground">Crédit de {money(row.referralCredit)} réservé</span>
          <Button variant="link" size="sm" className="px-0" name="intent" value="release" disabled={f.state !== "idle"}>
            Libérer
          </Button>
        </>
      ) : (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="link" size="sm" className="px-0" name="intent" value="reserve" disabled={f.state !== "idle"}>
              Réserver le crédit de {money(row.referralCredit)}
            </Button>
          </TooltipTrigger>
          <TooltipContent>Les autres factures du bureau se recalculent sans ce crédit</TooltipContent>
        </Tooltip>
      )}
      {f.data?.error && <span className="error">{f.data.error}</span>}
    </f.Form>
  );
}

/**
 * Rappel de la commande en grille libellé / valeur (modales et tiroir).
 * Chiffres de largeur fixe sur les montants seuls (valeurs texte) : un nom
 * en tabular-nums élargit ses traits d'union (relecture 8, défaut 4).
 */
function Facts({ items }: { items: [ReactNode, ReactNode, boolean?][] }) {
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-y-1.5 text-sm">
      {items.map(([k, v, strong], i) => (
        <Fragment key={i}>
          <dt className={cn("m-0 text-muted-foreground", strong && "font-medium text-foreground", strong && i > 0 && "border-t border-border pt-1.5")}>{k}</dt>
          <dd className={cn("m-0 pl-4 text-right break-words", typeof v === "string" && "tabular-nums", strong && "font-medium", strong && i > 0 && "border-t border-border pt-1.5")}>{v}</dd>
        </Fragment>
      ))}
    </dl>
  );
}

/** Client · HTVA · TVAC · acompte : ce que la modale Facturer rappelle (défaut 49). */
function recap(row: Row): [ReactNode, ReactNode, boolean?][] {
  const items: [ReactNode, ReactNode, boolean?][] = [
    // « Client » : toujours le client final (relecture 4, défaut 7) ; l'architecte par son bureau.
    ["Client", <span className="block text-right [overflow-wrap:anywhere]">{row.customer}</span>],
    ["Facturé à", <span className="block text-right [overflow-wrap:anywhere]">{row.billing?.kind === "direct" ? row.customer : row.firm}</span>],
  ];
  const net = amountOf(row);
  // Facture à l'architecte (une ancienne facture n'a pas de `kind`) : le prix public en rappel.
  if (row.billing && row.billing.kind !== "direct")
    items.push([PUBLIC, <span className="text-muted-foreground tabular-nums">{money(row.clientNet)}</span>]);
  if (row.referralCredit > 0) items.push(["Crédit parrainage", `−${money(row.referralCredit)}`]);
  items.push([BILLED, money(net - row.referralCredit), true]);
  const gross = grossOf(row);
  if (gross !== null) items.push(["À facturer TVAC", money(gross)]);
  // L'acompte pro se calcule sur le HTVA (domain/pro-deposit.ts) : sa base est dite.
  if (row.deposit && row.balance?.deposit != null)
    items.push([`Acompte ${row.deposit.percent} % HTVA`, money(row.balance.deposit)]);
  return items;
}

function InvoiceDialog({ row, number, today, onDone, onClose }: { row: Row; number: string; today: string; onDone: Done; onClose: () => void }) {
  const f = useDone(onDone, onClose);
  const in30 = new Date(Date.parse(today) + 30 * 86400_000).toISOString().slice(0, 10);
  return (
    <Modal title={`Facturer ${row.number}`} onClose={onClose}>
      <p className="-mt-2 text-sm text-muted-foreground [overflow-wrap:anywhere]">{row.project}</p>
      <Facts items={recap(row)} />
      {row.referralCredit > 0 && (
        <p className="text-sm text-muted-foreground">Le crédit parrainage est déduit et verrouillé</p>
      )}
      <f.Form method="post" className="lt-form">
        <input type="hidden" name="id" value={row.id} />
        <input type="hidden" name="credit" value={row.referralCredit} />
        {/* Constat 84 : la pièce comptable, unique, relie la décision à la comptabilité. */}
        <FormField label="N° de facture">
          <Input name="invoiceNumber" required maxLength={60} defaultValue={number} autoComplete="off" />
        </FormField>
        <FormField label="Échéance">
          <DateInput name="dueDate" defaultValue={in30} required />
        </FormField>
        {f.data?.error && <span className="error" role="alert">{f.data.error}</span>}
        <div className="modal-actions">
          <Button variant="outline" type="button" onClick={onClose}>
            Annuler
          </Button>
          <Button disabled={f.state !== "idle"}>
            {f.state !== "idle" ? "Enregistrement…" : "Facturer"}
          </Button>
        </div>
      </f.Form>
      {row.billing?.kind === "architect" && (row.referralCredit > 0 || row.creditReserved) && (
        <CreditReservation row={row} />
      )}
    </Modal>
  );
}

/** « Facturer la sélection » : un numéro par ligne, proposé à la suite, une échéance. */
function InvoiceManyDialog({
  rows,
  numbers,
  today,
  odoo,
  onDone,
  onClose,
}: {
  rows: Row[];
  numbers: string[];
  today: string;
  odoo: boolean;
  onDone: Done;
  onClose: () => void;
}) {
  const f = useDone(onDone, onClose);
  const in30 = new Date(Date.parse(today) + 30 * 86400_000).toISOString().slice(0, 10);
  const total = rows.reduce((n, r) => n + amountOf(r) - r.referralCredit, 0);
  return (
    <Modal title={odoo ? `Créer ${rows.length} factures dans Odoo` : `Facturer ${rows.length} commandes`} onClose={onClose}>
      <p className="-mt-2 text-sm text-muted-foreground">
        <span className="tabular-nums">{money(total)}</span> à facturer HTVA au total
      </p>
      <f.Form method="post" className="lt-form">
        <input type="hidden" name="intent" value={odoo ? "odoo-create-many" : "invoice-many"} />
        <ul className="m-0 list-none divide-y divide-border rounded-md border border-border p-0">
          {rows.map((r, i) => (
            <li key={r.id} className="grid gap-2 p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
              <input type="hidden" name="ids" value={r.id} />
              <input type="hidden" name={`credit-${r.id}`} value={r.referralCredit} />
              <span className="min-w-0">
                {/* Le nom en titre, le numéro dessous (relecture 5, défaut 15). */}
                <span className="block text-sm font-medium break-words">{r.project}</span>
                <span className="block text-xs break-words text-muted-foreground">
                  <span className="whitespace-nowrap">{r.number}</span> · {r.firm} · <span className="tabular-nums">{money(amountOf(r) - r.referralCredit)}</span> à facturer HTVA
                </span>
              </span>
              {!odoo && (
                <Input
                  name={`invoiceNumber-${r.id}`}
                  aria-label={`N° de facture de ${r.number}`}
                  required
                  maxLength={60}
                  defaultValue={numbers[i] ?? ""}
                  autoComplete="off"
                  className="sm:w-40"
                />
              )}
            </li>
          ))}
        </ul>
        {!odoo && (
          <FormField label="Échéance">
            <DateInput name="dueDate" defaultValue={in30} required />
          </FormField>
        )}
        {f.data?.error && <span className="error" role="alert">{f.data.error}</span>}
        <div className="modal-actions">
          <Button variant="outline" type="button" onClick={onClose}>
            Annuler
          </Button>
          <Button disabled={f.state !== "idle"}>
            {f.state !== "idle" ? "Enregistrement…" : odoo ? "Créer les brouillons" : `Facturer ${rows.length} commandes`}
          </Button>
        </div>
      </f.Form>
    </Modal>
  );
}

function PaidDialog({ row, today, onDone, onClose }: { row: Row; today: string; onDone: Done; onClose: () => void }) {
  const f = useDone(onDone, onClose);
  const number = invoiceNumberOf(row);
  const gross = grossDueOf(row);
  // Le montant encaissé est TVAC ; le HTVA en second (relecture 4, défaut 17).
  return (
    <Modal title={`Paiement de ${row.number}`} onClose={onClose}>
      <Facts
        items={[
          ["Facture", number ? <InvoiceNumber number={number} /> : "sans n° comptable"],
          ["Payé par", <span className="block [overflow-wrap:anywhere]">{row.billing?.kind === "direct" ? row.customer : row.firm}</span>],
          ...(gross !== null
            ? ([
                ["À encaisser TVAC", money(gross), true],
                ["dont HTVA", <span className="text-muted-foreground">{money(dueOf(row))}</span>],
              ] as [ReactNode, ReactNode, boolean?][])
            : ([["À encaisser HTVA", money(dueOf(row)), true]] as [ReactNode, ReactNode, boolean?][])),
        ]}
      />
      {/* Seulement si le bureau a un parrain, nommé (relecture 6, défaut 16). */}
      {row.referrer && (
        <p className="text-sm break-words text-muted-foreground">
          La commission de parrainage de {row.referrer} devient acquise
        </p>
      )}
      <f.Form method="post" className="lt-form">
        <input type="hidden" name="id" value={row.id} />
        <input type="hidden" name="intent" value="paid" />
        <FormField label="Payé le">
          <DateInput name="paidOn" defaultValue={today} max={today} required />
        </FormField>
        {f.data?.error && <span className="error" role="alert">{f.data.error}</span>}
        <div className="modal-actions">
          <Button variant="outline" type="button" onClick={onClose}>
            Annuler
          </Button>
          <Button disabled={f.state !== "idle"}>
            Marquer payé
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
      {row.credited > 0 && <p className="text-sm text-muted-foreground">Déjà noté : {money(row.credited)} HTVA</p>}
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
      <p className="text-sm text-muted-foreground">Le devis est archivé. Rien n'est envoyé au client.</p>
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
      <Facts items={recap(row)} />
      <p className="text-sm text-muted-foreground">Un brouillon part dans Odoo pour {row.firm}. Il se valide dans Odoo</p>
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
 * Constat 9 : le calcul complet. Facturé et solde n'apparaissent que s'ils
 * diffèrent du total (avoir, crédit de parrainage).
 */
function breakdown(row: Row) {
  const b = row.billing;
  const lines: [ReactNode, ReactNode, boolean?][] = [];
  if (b?.kind === "architect") {
    lines.push(["Marchandise prix public", money(b.merchandisePublic!)]);
    lines.push([
      `Remise${b.className ? ` ${b.className}` : ""} −${b.discount} %`,
      `−${money(b.merchandisePublic! - b.merchandisePro!)}`,
    ]);
    lines.push(["Marchandise prix pro", money(b.merchandisePro!)]);
    if (b.delivery) lines.push([`Livraison ${b.deliveryPercent} %`, money(b.delivery)]);
  }
  if (b) {
    const gross = b.gross ?? (b.kind === "direct" ? row.clientGross : null);
    lines.push([billedLabel(row, "HTVA"), money(b.net), true]);
    if (gross !== null) {
      lines.push(["TVA", money(b.tax ?? gross - b.net)]);
      lines.push([billedLabel(row, "TVAC"), money(gross)]);
    }
    if (b.kind !== "direct") lines.push([PUBLIC, money(row.clientNet)]);
  } else {
    // Pas encore contresigné : seul le prix public existe, nommé comme tel.
    lines.push([PUBLIC, money(row.clientNet), true]);
    lines.push(["TVA", money(row.clientGross - row.clientNet)]);
    lines.push(["Prix public TVAC", money(row.clientGross)]);
  }
  const x = row.balance;
  if (x && (x.creditNotes || x.referral)) {
    if (x.creditNotes) lines.push(["Avoirs", `−${money(x.creditNotes)}`]);
    if (x.referral)
      lines.push([
        row.status === "invoiced" ? "Crédit parrainage déduit" : row.creditReserved ? "Crédit parrainage réservé" : "Crédit parrainage à déduire",
        `−${money(x.referral)}`,
      ]);
    lines.push([row.paidAt ? "Solde réglé HTVA" : "Solde HTVA", money(x.due), true]);
  }
  if (row.deposit && x && x.deposit !== null && row.status === "signed")
    lines.push([
      `Acompte ${row.deposit.percent} % HTVA${row.deposit.small ? " (petit projet)" : ""}`,
      money(x.deposit),
    ]);
  return lines;
}

/** Statut de la ligne, dans le lexique des étapes (constat 7). */
function Status({ r, today }: { r: Row; today: string }) {
  if (r.status === "accepted")
    return r.late ? (
      <span className="lt-status">
        {/* « En retard » : le groupe dit déjà « En attente de contresignature »,
            la colonne Statut garde sa juste largeur (relecture 5, défaut 3). */}
        <StatusBadge status="late" title="Contresignature en retard">
          En retard
        </StatusBadge>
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
      {r.accountingIssue && <small className="danger-text">Comptabilité : {r.accountingIssue}</small>}
    </span>
  );
}

/**
 * Colonne « Facture » (relecture 4, W2 Midday) : n°, puis l'échéance et
 * l'échéance relative dessous (« dans 17 j »), ou la date du paiement.
 */
function InvoiceCell({ r, today }: { r: Row; today: string }) {
  if (r.status !== "invoiced") return null;
  const number = invoiceNumberOf(r);
  return (
    // Trois lignes au même x d'une facture à l'autre : n°, échéance, échéance relative.
    <span className="grid min-w-0 justify-items-start gap-0.5 text-xs text-muted-foreground">
      {/* Tableau de 1024 à 1280 px : le n° sur deux lignes au plus, la copie
          reste dans le tiroir (relecture 8, défaut 2). */}
      {number ? <InvoiceNumber number={number} copyClassName="lg:max-xl:hidden" /> : <span>sans n° comptable</span>}
      {r.paidAt ? (
        <span className="whitespace-nowrap">payé le {shortDay(r.paidAt)}</span>
      ) : r.dueDate ? (
        // Échéance et échéance relative sur une ligne (relecture 6, défaut 3).
        <span className="flex flex-wrap gap-x-1">
          <span className={cn("whitespace-nowrap", overdue(r, today) && "font-medium text-(--warn)")}>éch. {shortDay(r.dueDate)}</span>
          <span aria-hidden="true">·</span>
          <DueIn due={r.dueDate} today={today} />
        </span>
      ) : null}
    </span>
  );
}

/** « dans 17 j » sous l'échéance : orange en retard, appuyé sous 7 jours. */
function DueIn({ due, today }: { due: string; today: string }) {
  const d = dueIn(due, today);
  return (
    <span
      className={cn(
        "whitespace-nowrap",
        d.tone === "late" && "font-medium text-(--warn)",
        d.tone === "soon" && "font-medium text-foreground",
      )}
    >
      {d.text}
    </span>
  );
}

type Kind = "invoice" | "paid" | "credit" | "cancel" | "odoo" | "detail" | "remind";
type Open = { kind: Kind; row: Row } | { kind: "many"; rows: Row[] } | null;

/** Action principale de la ligne, en secondaire (défaut 45). */
function MainAction({ r, open, odoo, size = "sm" }: { r: Row; open: (o: Open) => void; odoo: boolean; size?: "sm" | "default" }) {
  if (r.status === "signed")
    return (
      <Button type="button" variant="outline" size={size} onClick={() => open({ kind: odoo ? "odoo" : "invoice", row: r })}>
        {odoo ? "Créer dans Odoo" : "Facturer"}
      </Button>
    );
  if (r.status === "invoiced" && !r.paidAt && !odoo)
    return (
      <Button type="button" variant="outline" size={size} onClick={() => open({ kind: "paid", row: r })}>
        Marquer payé
      </Button>
    );
  if (canRemind(r)) return <RemindButton r={r} />;
  return null;
}

/** Devis signé (PDF de la version acceptée, avec la page d'acceptation). */
const signedPdf = (r: Row) => `/app/quotes/${r.quoteId}/documents?modele=commercial&version=${r.version}`;

/** Menu « … » de la ligne (défaut 44) : documents, avoir, puis Annuler en rouge. */
function RowMenu({ r, open, odoo }: { r: Row; open: (o: Open) => void; odoo: boolean }) {
  const credit = r.status === "invoiced" && r.billing?.kind === "architect";
  const cancel = r.status === "signed";
  const manual = odoo && (r.status === "signed" || (r.status === "invoiced" && !r.paidAt));
  return (
    // Non modal : la fenêtre qui s'ouvre ensuite reprend le focus sans voile resté posé.
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" size="icon-sm" aria-label={`Autres actions pour ${r.number}`}>
          <MoreHorizontalIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-52">
        {canRemind(r) && (
          <DropdownMenuItem onSelect={() => open({ kind: "remind", row: r })}>Relancer l'architecte</DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={() => open({ kind: "detail", row: r })}>Voir le détail</DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link to={`/app/quotes/${r.quoteId}`}>Voir le devis</Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <a href={signedPdf(r)} download>
            Télécharger le devis signé
          </a>
        </DropdownMenuItem>
        {manual && (
          <DropdownMenuItem onSelect={() => open({ kind: r.status === "signed" ? "invoice" : "paid", row: r })}>
            Saisir à la main
          </DropdownMenuItem>
        )}
        {credit && (
          <DropdownMenuItem onSelect={() => open({ kind: "credit", row: r })}>
            {r.credited > 0 ? `Avoirs : ${money(r.credited)}` : "Noter un avoir"}
          </DropdownMenuItem>
        )}
        {cancel && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={() => open({ kind: "cancel", row: r })}>
              Annuler la commande
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Frise Accepté → Contresigné → Facturé → Payé, datée (W4 Midday, M3 On). */
function Timeline({ r, today }: { r: Row; today: string }) {
  const steps: Step[] = [
    { label: r.direct ? "Commandé par le client" : "Accepté par le client", at: r.acceptedAt, note: r.client },
    r.direct
      ? { label: "Commande directe", at: r.acceptedAt }
      : {
          label: "Contresigné",
          at: r.architectSignedAt,
          note: r.architectSignedAt
            ? r.firm
            : r.late
              ? `En retard depuis le ${day(r.deadline)}`
              : `Avant le ${day(r.deadline)}`,
          warn: !r.architectSignedAt && r.late,
        },
    {
      label: "Facturé",
      at: r.invoicedAt,
      note: invoiceNumberOf(r) ?? undefined,
    },
    {
      label: "Payé",
      at: r.paidAt,
      note: !r.paidAt && r.dueDate ? `Échéance le ${day(r.dueDate)} · ${dueIn(r.dueDate, today).text}` : undefined,
      warn: overdue(r, today),
    },
  ];
  return <Steps steps={steps} day={day} />;
}

/** Tiroir du détail (défaut 4) : à droite, ou du bas sous 640 px. */
function DetailSheet({ r, open, odoo, today, onClose }: { r: Row | null; open: (o: Open) => void; odoo: boolean; today: string; onClose: () => void }) {
  const narrow = useNarrow();
  const number = r ? invoiceNumberOf(r) : null;
  return (
    <Sheet open={!!r} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side={narrow ? "bottom" : "right"}
        className={cn("gap-0", narrow ? "max-h-[85svh] rounded-t-xl" : "w-full sm:max-w-md")}
        onOpenAutoFocus={(e) => {
          // Le focus va au tiroir, pas au premier bouton (son infobulle s'ouvrirait).
          e.preventDefault();
          (e.currentTarget as HTMLElement).focus();
        }}
      >
        {r && (
          <>
            <SheetHeader className="gap-1 border-b pr-12">
              {/* Le nom en titre, le numéro dessous (relecture 5, défaut 15). */}
              <SheetTitle className="break-words">{r.project}</SheetTitle>
              <SheetDescription className="whitespace-nowrap">{r.number}</SheetDescription>
              {/* Badge sous le titre, sur le bord gauche (relecture 3, défaut 27). */}
              <div className="mt-1">
                <Status r={r} today={today} />
              </div>
              <p className="mt-3 grid gap-0.5">
                <span className="text-sm text-muted-foreground">{r.billing ? billedLabel(r, "HTVA") : PUBLIC}</span>
                <span className="text-2xl font-semibold whitespace-nowrap tabular-nums">{money(amountOf(r))}</span>
              </p>
            </SheetHeader>
            <div className="grid min-h-0 flex-1 content-start gap-6 overflow-y-auto overscroll-contain p-4">
              <section aria-labelledby="detail-etapes" className="grid gap-3">
                <h3 id="detail-etapes" className="text-sm font-medium">Étapes</h3>
                <Timeline r={r} today={today} />
              </section>
              <section aria-labelledby="detail-montant" className="grid gap-3">
                <h3 id="detail-montant" className="text-sm font-medium">Montant</h3>
                <Facts items={breakdown(r)} />
              </section>
              <section aria-labelledby="detail-parties" className="grid gap-3">
                <h3 id="detail-parties" className="text-sm font-medium">Parties</h3>
                <Facts
                  items={[
                    ["Client", <span className="block [overflow-wrap:anywhere]">{r.customer}</span>],
                    ...(r.customer !== r.client ? [["Accepté par", <span className="block [overflow-wrap:anywhere]">{r.client}</span>] as [ReactNode, ReactNode]] : []),
                    ...(r.direct ? [] : [["Architecte", <span className="block [overflow-wrap:anywhere]">{r.firm}</span>] as [ReactNode, ReactNode]]),
                    ...(number ? [["N° de facture", <InvoiceNumber number={number} />] as [ReactNode, ReactNode]] : []),
                  ]}
                />
              </section>
              {r.status === "signed" && r.billing?.kind === "architect" && (r.referralCredit > 0 || r.creditReserved) && (
                <CreditReservation row={r} />
              )}
            </div>
            <SheetFooter className="flex-row flex-wrap justify-end border-t">
              <Button asChild variant="outline">
                <Link to={`/app/quotes/${r.quoteId}`}>Voir le devis</Link>
              </Button>
              <MainActionDefault r={r} open={open} odoo={odoo} />
            </SheetFooter>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

/** Dans le tiroir, l'action de l'étape est la principale. */
function MainActionDefault({ r, open, odoo }: { r: Row; open: (o: Open) => void; odoo: boolean }) {
  if (r.status === "signed")
    return <Button type="button" onClick={() => open({ kind: odoo ? "odoo" : "invoice", row: r })}>{odoo ? "Créer dans Odoo" : "Facturer"}</Button>;
  if (r.status === "invoiced" && !r.paidAt && !odoo)
    return <Button type="button" onClick={() => open({ kind: "paid", row: r })}>Marquer payé</Button>;
  if (canRemind(r)) return <RemindButton r={r} primary />;
  return null;
}

type Group = { key: string; title: string; rows: Row[]; fold?: boolean };

function GroupRows({
  g,
  sort,
  open,
  odoo,
  today,
  selected,
  toggle,
  active,
}: {
  g: Group;
  sort: Sort;
  open: (o: Open) => void;
  odoo: boolean;
  today: string;
  selected: Set<number>;
  toggle: (ids: number[], on: boolean) => void;
  /** Ligne ouverte dans le tiroir : surlignée derrière lui (relecture 3, défaut 27). */
  active: number | null;
}) {
  const sorted = sortRows(g.rows, sort, (r, key) => (key === "montant" ? billedOf(r) : new Date(dateOf(r)).getTime()));
  const selectable = g.key === "signed";
  const all = selectable && sorted.length > 0 && sorted.every((r) => selected.has(r.id));
  const some = selectable && sorted.some((r) => selected.has(r.id));
  const head = (
    <TableRow className="hover:bg-transparent">
      <th colSpan={7} scope="colgroup" className="bg-(--paper) px-2 pt-5 pb-2 text-left align-bottom font-normal max-lg:px-0 max-lg:bg-transparent">
        <span className="flex items-center gap-3">
          {selectable && sorted.length > 0 && (
            <Checkbox
              checked={all ? true : some ? "indeterminate" : false}
              onCheckedChange={(v) => toggle(sorted.map((r) => r.id), v === true)}
              aria-label={`Tout sélectionner : ${g.title}`}
            />
          )}
          {g.fold ? (
            <CollapsibleTrigger asChild>
              <Button type="button" variant="ghost" size="sm" className="-ml-2 gap-1 px-2 font-medium [&[data-state=open]>svg]:rotate-90">
                <ChevronRightIcon className="transition-transform" aria-hidden="true" />
                {g.title}
                <Count>{g.rows.length}</Count>
              </Button>
            </CollapsibleTrigger>
          ) : (
            <span className="font-medium text-foreground">
              {g.title}<Count>{g.rows.length}</Count>
            </span>
          )}
        </span>
      </th>
    </TableRow>
  );
  const body = sorted.length ? (
    sorted.map((r) => {
      const b = r.billing;
      const checked = selected.has(r.id);
      return (
        <TableRow
          key={r.id}
          id={`decision-${r.id}`}
          data-state={checked ? "selected" : undefined}
          data-active={active === r.id ? "" : undefined}
          aria-current={active === r.id ? "true" : undefined}
          className={cn(
            "data-[active]:bg-muted data-[state=selected]:bg-accent/50 lg:[&>td]:py-1.5 lg:max-xl:[&>td]:py-1 max-lg:relative max-lg:grid max-lg:grid-cols-[minmax(0,1fr)_auto] max-lg:gap-x-3 max-lg:gap-y-1 max-lg:py-3",
            r.late && "shadow-[inset_3px_0_0_var(--warn)] max-lg:pl-3",
          )}
        >
          {/* Colonne des cases dans tous les groupes, vide hors « À facturer » :
              Projet commence au même x partout (relecture 3, défaut 6). */}
          <TableCell className="w-8 pr-0 align-top max-lg:hidden">
            {selectable && (
              <Checkbox
                checked={checked}
                onCheckedChange={(v) => toggle([r.id], v === true)}
                aria-label={`Sélectionner ${r.number}`}
              />
            )}
          </TableCell>
          <TableCell
            className="max-w-0 align-top whitespace-normal max-lg:col-span-2 max-lg:row-start-1 max-lg:max-w-none max-lg:p-0"
          >
            {/* Sur mobile, la case est à gauche du titre qu'elle coche (relecture 4, défaut 16).
                Le nom passe en titre, le numéro dessous (défaut 15). */}
            <div className="flex min-w-0 items-start gap-3">
              {selectable && (
                <span className="flex lg:hidden">
                  <Checkbox
                    className="relative z-[1] mt-0.5 after:absolute after:-inset-3 after:content-['']"
                    checked={checked}
                    onCheckedChange={(v) => toggle([r.id], v === true)}
                    aria-label={`Sélectionner ${r.number}`}
                  />
                </span>
              )}
              <div className="min-w-0 flex-1">
                {/* Titre sur deux lignes au plus (M8) ; sur mobile, toute la carte ouvre le détail. */}
                <Button
                  type="button"
                  variant="link"
                  className="block h-auto max-w-full p-0 text-left font-medium whitespace-normal text-foreground max-lg:static max-lg:after:absolute max-lg:after:inset-0 max-lg:after:content-['']"
                  aria-haspopup="dialog"
                  onClick={() => open({ kind: "detail", row: r })}
                >
                  <span className="break-words">{r.project}</span>
                </Button>
                {/* Le nom en titre, le numéro dessous (relecture 5, défaut 15) ;
                    sans la colonne Date (moins de 1536 px), la date le suit. */}
                <span className="block text-xs whitespace-nowrap text-muted-foreground">
                  {r.number}
                  <span className="hidden lg:max-2xl:inline"> · {shortDay(dateOf(r))}</span>
                </span>
                {/* Sous 1280 px : le client sur une ligne, le bureau sur la
                    suivante, sans préfixe (relecture 8, défaut 2) ; au-delà,
                    colonne « Client · Architecte ». */}
                <span className="block text-xs break-words text-muted-foreground xl:hidden">{r.customer}</span>
                {!r.direct && (
                  <span className="block text-xs break-words text-muted-foreground xl:hidden">
                    <span className="sr-only">Architecte : </span>
                    {r.firm}
                  </span>
                )}
              </div>
            </div>
          </TableCell>
          {/* Client et architecte dans leur colonne : la ligne garde deux ou
              trois lignes de texte (relecture 6, défaut 3). */}
          {/* Sous 1280 px, les colonnes Client et Date se replient à 0 en
              gardant leur cellule (grille fixe du tableau) ; leur contenu
              passe sous le titre. */}
          <TableCell className="align-top break-words whitespace-normal text-xs max-xl:p-0 max-lg:hidden">
            {/* Client puis architecte à la suite, sans ligne à moitié vide ;
                l'en-tête « Client · Architecte » les nomme. Lignes d'au plus
                80 px (relecture 7, défaut 7). */}
            <span className="max-xl:hidden">
              {r.customer}
              {!r.direct && (
                <span className="text-muted-foreground">
                  {" · "}
                  <span className="sr-only">Architecte : </span>
                  {r.firm}
                </span>
              )}
            </span>
          </TableCell>
          <TableCell className="align-top text-muted-foreground tabular-nums max-2xl:p-0 max-lg:hidden">
            <span className="max-2xl:hidden">{shortDay(dateOf(r))}</span>
          </TableCell>
          <TableCell className="align-top text-right max-lg:col-start-2 max-lg:row-start-2 max-lg:w-auto max-lg:self-center max-lg:p-0">
            {/* Une seule base dans la colonne : le montant à facturer ; le prix
                public en sous-ligne grise nommée (relecture 3, défaut 1). */}
            {b ? (
              <span className="block font-medium tabular-nums">{money(b.net)}</span>
            ) : (
              <span className="block text-muted-foreground max-lg:hidden" title="Connu à la contresignature">—</span>
            )}
            {b?.kind === "direct" ? (
              <span className="block text-xs text-muted-foreground max-lg:hidden">au client, prix public</span>
            ) : (
              <span
                className="block text-xs whitespace-nowrap text-muted-foreground tabular-nums lg:max-xl:whitespace-normal"
                title={b?.kind === "architect" && b.discount ? `Remise ${b.className ? `${b.className} ` : ""}−${b.discount} %` : undefined}
              >
                public <span className="whitespace-nowrap">{money(r.clientNet)}</span>
              </span>
            )}
          </TableCell>
          <TableCell className="align-top whitespace-normal max-lg:col-start-1 max-lg:row-start-2 max-lg:w-auto max-lg:min-w-0 max-lg:self-center max-lg:p-0 max-lg:[&_small]:hidden">
            <Status r={r} today={today} />
            {/* La facture sous le badge : pas de colonne vide dans les groupes
                sans facture (relecture 6, défaut 3). Sur téléphone aussi, n°
                et échéance : la carte montre ce que la recherche a trouvé
                (relecture 7, défaut 6) ; le bouton copier passe au-dessus du
                lien de la carte. */}
            {r.status === "invoiced" && (
              <span className="relative z-[1] mt-1 block max-lg:w-fit max-lg:max-w-full">
                <InvoiceCell r={r} today={today} />
              </span>
            )}
          </TableCell>
          <TableCell className="pr-0 align-top max-lg:relative max-lg:z-[1] max-lg:col-span-2 max-lg:row-start-3 max-lg:w-auto max-lg:p-0 max-lg:pt-1">
            {/* Actions alignées sur la première ligne du titre (défaut 13). */}
            <div className={cn("-my-1.5 flex items-center justify-end gap-1 max-lg:my-0 max-lg:justify-start", !odoo && "lg:max-xl:flex-col lg:max-xl:items-end")}>
              <MainAction r={r} open={open} odoo={odoo} />
              <RowMenu r={r} open={open} odoo={odoo} />
            </div>
          </TableCell>
        </TableRow>
      );
    })
  ) : (
    <TableRow className="hover:bg-transparent">
      <TableCell colSpan={7} className="text-muted-foreground max-lg:px-0">Rien pour l’instant</TableCell>
    </TableRow>
  );
  if (!g.fold)
    return (
      <TableBody data-group={g.key}>
        {head}
        {body}
      </TableBody>
    );
  // « Payés (30 j) » replié par défaut (défaut 41).
  return (
    <>
      <TableBody data-group={g.key}>{head}</TableBody>
      <CollapsibleContent asChild>
        <TableBody>{body}</TableBody>
      </CollapsibleContent>
    </>
  );
}

const FILTERS = [
  { key: "signed", title: "À facturer" },
  { key: "accepted", title: "En attente de contresignature" },
  { key: "invoiced", title: "À encaisser" },
] as const;

export default function ToInvoice() {
  const { rows, q, found, odooAvailable, numbers, today } = useLoaderData<typeof loader>();
  // La file arrive de la plus ancienne à la plus récente : l'urgent d'abord.
  const sort = useSort({ key: "date", dir: "asc" });
  const [params] = useSearchParams();
  const filter = FILTERS.find((f) => f.key === params.get("etat"))?.key ?? null;
  const [dialog, setDialog] = useState<Open>(null);
  const [detail, setDetail] = useState<Row | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const close = () => setDialog(null);
  const done: Done = (m) => {
    toast.success(m);
    setSelected(new Set());
    setDetail(null);
  };
  const [ask, confirmDialog] = useConfirm();
  const open = (o: Open) => {
    if (o?.kind === "detail") return setDetail(o.row);
    if (o?.kind === "remind") {
      const row = o.row;
      void ask(remindCopy(row)).then((ok) => ok && remind(row));
      return;
    }
    setDetail(null);
    setDialog(o);
  };
  const groups: Group[] = [
    { key: "signed", title: "À facturer", rows: rows.filter((r) => r.status === "signed") },
    { key: "accepted", title: "En attente de contresignature", rows: rows.filter((r) => r.status === "accepted") },
    { key: "invoiced", title: "À encaisser", rows: rows.filter((r) => r.status === "invoiced" && !r.paidAt) },
    { key: "paid", title: "Payés (30 j)", rows: rows.filter((r) => r.status === "invoiced" && r.paidAt), fold: true },
  ];
  // Recherche : seuls les groupes qui répondent restent, sans « Rien pour
  // l'instant » au-dessus des autres (relecture 6, défaut 1).
  const shown = (filter ? groups.filter((g) => g.key === filter) : groups).filter((g) => !q || g.rows.length > 0);
  const older = found?.length ? found : null;
  const nothing = !!q && shown.length === 0 && !older;
  // Une ligne traitée (facturée, annulée) sort de la sélection.
  const signedIds = useMemo(() => new Set(groups[0].rows.map((r) => r.id)), [rows]);
  useEffect(() => {
    setSelected((s) => {
      const kept = new Set([...s].filter((id) => signedIds.has(id)));
      return kept.size === s.size ? s : kept;
    });
  }, [signedIds]);
  const toggle = (ids: number[], on: boolean) =>
    setSelected((s) => {
      const next = new Set(s);
      for (const id of ids) on ? next.add(id) : next.delete(id);
      return next;
    });
  const picked = groups[0].rows.filter((r) => selected.has(r.id));
  const href = (key: string | null) => {
    const p = new URLSearchParams(params);
    if (key) p.set("etat", key);
    else p.delete("etat");
    const s = p.toString();
    return s ? `?${s}` : ".";
  };
  const clearSearch = (() => {
    const p = new URLSearchParams(params);
    p.delete("q");
    const s = p.toString();
    return s ? `?${s}` : ".";
  })();
  // Recherche pendant la frappe, avec un délai (même mécanisme que Devis).
  const submit = useSubmit();
  const timer = useRef<ReturnType<typeof setTimeout>>();
  function apply(form: HTMLFormElement | null, delay = 0) {
    if (!form) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => submit(form, { replace: true, preventScrollReset: true }), delay);
  }
  // Le champ suit l'adresse (« Effacer la recherche », retour arrière) sauf pendant la saisie.
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const el = searchRef.current;
    if (el && document.activeElement !== el && el.value !== q) el.value = q;
  }, [q]);
  return (
    <main id="contenu" className="workspace invoice-page">
      <header className="list-header">
        <div>
          <h1>À facturer</h1>
        </div>
      </header>
      {/* Bandeau de trois totaux, cliquables comme filtres (défaut 43, W2 Midday). */}
      <nav aria-label="Filtrer par étape">
        <KpiGrid className="grid-cols-1 sm:grid-cols-3" rail>
        {FILTERS.map((f) => {
          const g = groups.find((x) => x.key === f.key)!;
          const total = g.rows.reduce((n, r) => n + amountOf(r), 0);
          const late =
            f.key === "accepted"
              ? g.rows.filter((r) => r.late).length
              : f.key === "invoiced"
                ? g.rows.filter((r) => overdue(r, today)).length
                : 0;
          const on = filter === f.key;
          return (
            <KpiCard
              key={f.key}
              label={f.title}
              count={g.rows.length}
              value={money(total)}
              zero={total === 0}
              to={href(on ? null : f.key)}
              current={on}
              alert={late > 0}
              foot={
                <>
                  {/* La base du montant, toujours nommée (relecture 3, défaut 1). */}
                  <span className="block font-normal text-muted-foreground">
                    {/* La base seule : le titre de la carte dit déjà l'étape (relecture 4, défaut 16). */}
                    {f.key === "accepted" ? PUBLIC : "HTVA"}
                  </span>
                  {late > 0 &&
                    (f.key === "accepted"
                      ? `${late} en retard de contresignature`
                      : `${late} échéance${late > 1 ? "s" : ""} dépassée${late > 1 ? "s" : ""}`)}
                </>
              }
              title={f.key === "accepted" ? "Prix public : le montant à facturer se fixe à la contresignature" : undefined}
            />
          );
        })}
        </KpiGrid>
      </nav>
      <div className="mt-6 flex flex-wrap items-center gap-3">
        <Form method="get" role="search" className="min-w-0 flex-1 sm:max-w-sm">
          {filter && <input type="hidden" name="etat" value={filter} />}
          {/* La file se filtre pendant la frappe, comme Devis (relecture 6, défaut 1). */}
          <SearchField
            ref={searchRef}
            wrapperClassName="max-w-none"
            name="q"
            defaultValue={q}
            onChange={(e) => apply(e.currentTarget.form, 250)}
            aria-label="Rechercher une facture"
            placeholder="Rechercher un devis, un client…"
            title="N° de facture, devis, projet, client ou bureau"
          />
        </Form>
        {filter && (
          <Button asChild variant="ghost" size="sm">
            <Link to={href(null)} replace preventScrollReset>
              Tout afficher
            </Link>
          </Button>
        )}
        {/* Tri en feuille tant que le tableau est en cartes ou sans colonne Date. */}
        <span className="2xl:hidden">
          <SortSheet sort={sort} always />
        </span>
      </div>
      {!nothing && (
      <Collapsible asChild>
        <table data-slot="table" className="mt-4 w-full caption-bottom text-sm lg:table-fixed">
          <TableHeader className="sticky top-0 z-10 max-[1180px]:top-16 max-lg:sr-only [&_th]:bg-background [&_th]:shadow-[inset_0_-1px_0_var(--border)]">
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-8">
                <span className="sr-only">Sélection</span>
              </TableHead>
              <TableHead className="text-muted-foreground">Projet</TableHead>
              {/* Colonnes à la largeur de leur contenu, Projet prend le reste
                  (relecture 5, défaut 3) : même grille pour tous les groupes.
                  Client à part, facture sous le statut (relecture 6, défaut 3). */}
              <TableHead className="w-60 text-muted-foreground max-[1439px]:w-56 max-xl:w-0 max-xl:px-0">
                <span className="max-xl:hidden">Client · Architecte</span>
              </TableHead>
              {/* Lignes d'au plus 80 px (relecture 7, défaut 7) : sous 1536 px,
                  la date passe sous le numéro et le statut prend sa place. */}
              <SortHeader column="date" sort={sort} className="w-20 max-2xl:w-0 max-2xl:px-0 max-2xl:[&>*]:hidden">
                Date
              </SortHeader>
              <SortHeader column="montant" sort={sort} className="lt-num w-32 max-xl:w-26 max-xl:whitespace-normal">
                {BILLED}
              </SortHeader>
              <TableHead className="w-52 text-muted-foreground max-xl:w-41">Statut</TableHead>
              {/* Largeur fixe : « Marquer payé » et « … » au même x dans tous les groupes (défaut 6). */}
              {/* De 1024 à 1279 px, sans Odoo, « … » passe sous l'action
                  principale : la colonne tient dans 128 px et le bureau du
                  projet sur une ligne (relecture 8, défaut 2). */}
              <TableHead className={cn("w-40 pr-0", !odooAvailable && "max-xl:w-32")}>
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          {shown.map((g) => (
            <GroupRows key={g.key} g={g} sort={sort} open={open} odoo={odooAvailable} today={today} selected={selected} toggle={toggle} active={detail?.id ?? null} />
          ))}
          {older && (
            <GroupRows
              g={{ key: "found", title: "Factures plus anciennes", rows: older }}
              sort={sort}
              open={open}
              odoo={odooAvailable}
              today={today}
              selected={selected}
              toggle={toggle}
              active={detail?.id ?? null}
            />
          )}
        </table>
      </Collapsible>
      )}
      {nothing && (
        <EmptyState
          role="status"
          icon={<SearchX />}
          title={`Rien pour « ${q} »`}
          description="N° de facture, devis, projet, client ou bureau"
          action={
            <Button variant="outline" asChild>
              <Link to={clearSearch} replace preventScrollReset>
                Effacer la recherche
              </Link>
            </Button>
          }
        />
      )}
      {/* Barre d'actions groupées, à la sélection (défaut 45, W2 Outseta). */}
      {picked.length > 0 && (
        <div
          role="region"
          aria-label="Actions sur la sélection"
          className="sticky bottom-[calc(var(--tabs-h)+1rem)] z-10 mx-auto mt-4 flex w-fit max-w-full flex-wrap items-center gap-3 rounded-lg border border-border bg-background p-2 pl-4 shadow-lg"
        >
          <span className="text-sm tabular-nums">
            {picked.length} sélectionnée{picked.length > 1 ? "s" : ""} ·{" "}
            {money(picked.reduce((n, r) => n + amountOf(r), 0))} à facturer HTVA
          </span>
          <Button type="button" variant="ghost" size="sm" onClick={() => setSelected(new Set())}>
            Désélectionner
          </Button>
          <Button type="button" size="sm" onClick={() => open({ kind: "many", rows: picked })}>
            {odooAvailable ? "Créer dans Odoo" : "Facturer la sélection"}
          </Button>
        </div>
      )}
      {confirmDialog}
      <DetailSheet r={detail} open={open} odoo={odooAvailable} today={today} onClose={() => setDetail(null)} />
      {dialog?.kind === "invoice" && (
        <InvoiceDialog row={dialog.row} number={numbers[0] ?? ""} today={today} onDone={done} onClose={close} />
      )}
      {dialog?.kind === "many" && (
        <InvoiceManyDialog rows={dialog.rows} numbers={numbers} today={today} odoo={odooAvailable} onDone={done} onClose={close} />
      )}
      {dialog?.kind === "paid" && <PaidDialog row={dialog.row} today={today} onDone={done} onClose={close} />}
      {dialog?.kind === "credit" && <CreditNoteDialog row={dialog.row} onDone={done} onClose={close} />}
      {dialog?.kind === "odoo" && <OdooDialog row={dialog.row} onDone={done} onClose={close} />}
      {dialog?.kind === "cancel" && <CancelDialog row={dialog.row} onDone={done} onClose={close} />}
    </main>
  );
}
