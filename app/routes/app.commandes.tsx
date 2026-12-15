import { EmptyState } from "~/components/ui/empty";
import { Package as PackageIcon } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Link,
  useFetcher,
  useLoaderData,
  useNavigate,
  type LoaderFunctionArgs,
  type ShouldRevalidateFunctionArgs,
} from "react-router";
import { ChevronRightIcon, MoreHorizontalIcon } from "lucide-react";
import { SortHeader, SortSheet, onlySortChanged, sortRows, useSort, type Sort } from "../components/lists/Sort";
import { context, isExternal, requireAdmin } from "../services/context.server";
import { loadOrders, type ProjectOrders } from "../services/orders.server";
import { loadPurchases } from "../services/supplier-orders.server";
import { brandItemsLabel, brandNet, brandStep, type BrandOrderView } from "../domain/orders";
import {
  BrandControls,
  BrandDetail,
  DeliveredControl,
  MarkOrderedDialog,
  orderDay,
} from "../components/orders/OrderControls";
import { useUndoAfter } from "../components/ui/undo";
import type { UndoAction } from "../lib/undo";
import { pageTitle } from "../domain/brand";
import { money } from "../domain/format";
import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import { TableHead } from "~/components/ui/table";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "~/components/ui/collapsible";
import { TabCount, Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs";
import { cn } from "~/lib/utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";

export const meta = () => [{ title: pageTitle("Commandes") }];

// Commandes par marque (Cyril, 02/12/2026) : ce qui reste à commander chez
// chaque marque, ce qui est en route, ce qui est arrivé et reste à livrer.
// Shopify garde la confirmation de commande et le stock.
//
// Relecture du 14/12/2026 (défauts 14, 15, 36, 52, 53) : onglets Tabs,
// « Trier par » à droite, une ligne compacte par commande marque (marque ·
// articles · projet · montant propre à la marque), articles repliés,
// « Marquer commandé » en secondaire dans une fenêtre, sélection multiple.

const VIEWS = [
  { key: "a-commander", label: "À commander" },
  { key: "en-route", label: "En route" },
  { key: "a-livrer", label: "En boutique" },
  { key: "livres", label: "Livrés" },
] as const;
type View = (typeof VIEWS)[number]["key"];

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  requireAdmin(c);
  if (isExternal(c)) throw new Response("Réservé à Mikado Deco", { status: 403 });
  const url = new URL(request.url);
  const project = Number(url.searchParams.get("projet")) || null;
  const view = (VIEWS.find((v) => v.key === url.searchParams.get("vue"))?.key ??
    "a-commander") as View;
  // Constat 16 : Commandé et Arrivé lus sur les bons Shopify (brand.link).
  const { projects, shopifyError, purchasesRead, deliveredTotal, deliveredShown } =
    await loadOrders(c.shop, c.admin, {
      quoteId: project ?? undefined,
      purchases: () => loadPurchases(c.demo),
    });
  return { projects, shopifyError, purchasesRead, view, project, deliveredTotal, deliveredShown };
}

type Row = { p: ProjectOrders; b: BrandOrderView };

/** Changer de tri ne relit pas les commandes : elles se trient à l'écran. */
export function shouldRevalidate(args: ShouldRevalidateFunctionArgs) {
  return onlySortChanged(args) ? false : args.defaultShouldRevalidate;
}

/** Date de la commande : contresignature, commande chez la marque, ou livraison. */
const dateOf = (p: ProjectOrders, b?: BrandOrderView) => {
  const d = p.deliveredAt ?? b?.orderedAt ?? p.since;
  return d ? new Date(d).getTime() : null;
};

function rowsFor(projects: ProjectOrders[], view: View) {
  const open = projects.filter((p) => !p.deliveredAt);
  const rows: Row[] = open.flatMap((p) => p.brands.map((b) => ({ p, b })));
  if (view === "a-commander") return rows.filter((r) => brandStep(r.b) === "todo");
  if (view === "en-route") return rows.filter((r) => brandStep(r.b) === "ordered");
  return [];
}

const keyOf = (r: Row) => `${r.p.quoteId}\t${r.b.vendor}`;

/** Lien vers le projet : le titre entier, puis son numéro (même ordre que
 * Devis et À facturer, relecture 5, défaut 15). */
function ProjectLink({ p, date, reference }: { p: ProjectOrders; date?: string | null; reference?: string | null }) {
  return (
    <span className="grid min-w-0">
      {/* Anneau de focus arrondi avec marge, comme les liens de Devis (relecture 8, défaut 9). */}
      <Link
        to={`/app/quotes/${p.quoteId}`}
        className="-mx-1 inline-flex min-h-6 w-fit items-center rounded-md px-1 font-medium whitespace-normal break-words outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {p.title || p.number || `#${p.quoteId}`}
      </Link>
      {/* Sous 1180 px, la colonne de date se retire : la date (et la
          référence) suit le numéro, la place revient au projet (relecture 8,
          défaut 1). */}
      {(p.number || date) && (
        <span className="text-xs text-muted-foreground">
          {p.number && <span className="whitespace-nowrap">{p.number}</span>}
          {date && (
            <span className="hidden whitespace-nowrap sm:max-[1179px]:inline">
              {p.number ? " · " : ""}
              {orderDay(date)}
            </span>
          )}
          {reference && (
            <span className="hidden whitespace-nowrap sm:max-[1179px]:inline"> · réf. {reference}</span>
          )}
        </span>
      )}
    </span>
  );
}

/**
 * Case de sélection : la case shadcn de 16 px, avec une zone de toucher de
 * 40 px autour (relecture du 15/12/2026, défaut 22 ; WCAG 2.5.8).
 */
const HIT = "relative after:absolute after:-inset-3 after:content-['']";

/** Montant des commandes : le prix du devis, celui que paie le client (relecture 3, défaut 1). */
const AMOUNT = "Prix public HTVA";

function BrandRow({
  r,
  view,
  checked,
  toggle,
  onMark,
}: {
  r: Row;
  view: View;
  checked: boolean;
  toggle: (keys: string[], on: boolean) => void;
  onMark: Mark;
}) {
  const { p, b } = r;
  const ordered = brandStep(b) === "ordered";
  const date = ordered ? b.orderedAt : p.since;
  return (
    <Collapsible asChild>
      <tbody className="group/row border-b border-border last:border-b-0 max-sm:block">
        <tr
          data-state={checked ? "selected" : undefined}
          className="transition-colors hover:bg-muted/50 data-[state=selected]:bg-accent/50 max-sm:grid max-sm:grid-cols-[1.5rem_minmax(0,1fr)_auto_auto] max-sm:gap-x-3 max-sm:gap-y-2 max-sm:py-3"
        >
          <td className="w-10 p-2 pr-0 align-top max-sm:row-span-2 max-sm:p-0 max-sm:pt-0.5">
            <Checkbox
              className={HIT}
              checked={checked}
              onCheckedChange={(v) => toggle([keyOf(r)], v === true)}
              aria-label={`Sélectionner ${b.vendor}, ${p.number ?? p.title}`}
            />
          </td>
          <td className="w-40 p-2 align-top max-sm:w-auto max-sm:p-0">
            <span className="grid min-w-0">
              <span className="font-medium [overflow-wrap:anywhere]">{b.vendor}</span>
              <CollapsibleTrigger asChild>
                <Button
                  type="button"
                  variant="link"
                  className="h-auto min-h-6 w-fit gap-1 p-0 has-[>svg]:px-0 text-xs text-muted-foreground [&[data-state=open]>svg]:rotate-90"
                >
                  <ChevronRightIcon className="size-3 transition-transform" aria-hidden="true" />
                  {brandItemsLabel(b)}
                  <span className="sr-only"> de {b.vendor} pour {p.number ?? p.title}</span>
                </Button>
              </CollapsibleTrigger>
            </span>
          </td>
          {/* Téléphone : le projet sur toute la largeur, sous la marque ;
              « … » sur la ligne de la marque et du montant (relecture 6, défaut 14). */}
          <td className="p-2 align-top max-sm:col-span-3 max-sm:col-start-2 max-sm:row-start-2 max-sm:p-0">
            <ProjectLink p={p} date={date} reference={ordered ? b.reference : null} />
          </td>
          <td className="w-44 p-2 align-top text-muted-foreground max-[1179px]:hidden">
            {date ? <span className="block whitespace-nowrap">{orderDay(date)}</span> : "—"}
            {ordered && b.reference && (
              // Relecture 5, défaut 12 : la référence d'un bloc, jamais coupée à son tiret.
              <span className="block text-xs whitespace-nowrap">réf. {b.reference}</span>
            )}
          </td>
          <td className="w-36 p-2 text-right align-top font-medium tabular-nums max-sm:col-start-3 max-sm:row-start-1 max-sm:w-auto max-sm:p-0">
            {money(brandNet(b))}
          </td>
          <td
            className={cn(
              "w-44 p-2 text-right align-top max-sm:w-auto max-sm:p-0 max-sm:self-start [&_.orders-controls]:m-0 [&_.orders-row]:m-0 [&_.orders-row]:justify-end",
              b.link === "offline"
                ? "max-sm:col-start-4 max-sm:row-start-1"
                : "max-sm:col-span-3 max-sm:col-start-2 max-sm:row-start-3 max-sm:text-left",
            )}
          >
            {b.link === "offline" ? (
              <>
                {/* Défaut 14 : la référence et la date se demandent dans la fenêtre.
                    Relecture 3, défaut 13 : bouton outline comme À facturer ; sur
                    téléphone, l'action passe dans le menu « … » de la ligne. */}
                <Button type="button" variant="outline" size="sm" className="-my-1.5 max-sm:hidden" onClick={() => onMark([r])}>
                  {ordered ? "Marquer arrivé" : "Marquer commandé"}
                </Button>
                <DropdownMenu modal={false}>
                  <DropdownMenuTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      className="-my-1 -mr-1.5 sm:hidden"
                      aria-label={`Actions pour ${b.vendor}, ${p.number ?? p.title}`}
                    >
                      <MoreHorizontalIcon />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => onMark([r])}>
                      {ordered ? "Marquer arrivé" : "Marquer commandé"}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </>
            ) : (
              <BrandControls quoteId={p.quoteId} brand={b} compact />
            )}
          </td>
        </tr>
        <CollapsibleContent asChild>
          <tr className="max-sm:block">
            <td colSpan={6} className="px-2 pb-3 sm:pl-12 max-sm:block max-sm:px-0">
              <div className="rounded-md bg-muted/40 p-3 text-sm">
                <BrandDetail quoteId={p.quoteId} brand={b} />
                {p.access.length > 0 && (
                  <p className="mt-2 text-xs text-muted-foreground">Accès : {p.access.join(" · ")}</p>
                )}
                {view === "a-commander" && (p.customer || p.owner) && (
                  <p className="mt-2 text-xs text-muted-foreground">{[p.customer, p.owner].filter(Boolean).join(" · ")}</p>
                )}
              </div>
            </td>
          </tr>
        </CollapsibleContent>
      </tbody>
    </Collapsible>
  );
}

/** En-tête des listes (défaut 8) : tri par les colonnes Date et Montant ; masqué sous 640 px. */
function Head({ cells }: { cells: ReactNode }) {
  return (
    <thead className="max-sm:hidden">
      <tr className="border-b border-border">{cells}</tr>
    </thead>
  );
}

type Mark = (rows: Row[]) => void;

/** Barre d'actions groupées, à la sélection (W2 Outseta). */
function BulkBar({ rows, view, onClear, onMark }: { rows: Row[]; view: View; onClear: () => void; onMark: Mark }) {
  return (
    <div
      role="region"
      aria-label="Actions sur la sélection"
      className="sticky bottom-[calc(var(--tabs-h)+1rem)] z-10 mx-auto mt-4 flex w-fit max-w-full flex-wrap items-center gap-3 rounded-lg border border-border bg-background p-2 pl-4 shadow-lg"
    >
      <span className="text-sm tabular-nums">
        {rows.length} sélectionnée{rows.length > 1 ? "s" : ""} · {money(rows.reduce((n, r) => n + brandNet(r.b), 0))} prix public HTVA
      </span>
      <Button type="button" variant="ghost" size="sm" onClick={onClear}>
        Désélectionner
      </Button>
      <Button type="button" size="sm" onClick={() => onMark(rows)}>
        {view === "a-commander" ? "Marquer commandé" : "Marquer arrivé"}
      </Button>
    </div>
  );
}

function BrandList({ rows, view, sort }: { rows: Row[]; view: View; sort: Sort }) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // La fenêtre et l'envoi vivent ici, pas dans la ligne : la ligne quitte la
  // liste dès l'envoi, le toast « Annuler » doit rester possible.
  const f = useFetcher<{ ok?: string; error?: string }>();
  const [asking, setAsking] = useState<Row[] | null>(null);
  const step = view === "a-commander" ? "ordered" : "arrived";
  useUndoAfter(f, (sent): UndoAction | null => {
    if (sent.get("done") !== "1") return null;
    const items = sent.get("items");
    const verb = step === "ordered" ? "commandé" : "arrivé";
    return items
      ? {
          label: `${JSON.parse(String(items)).length} commandes marquées ${verb}es`,
          action: "/app/suivi",
          data: { items: String(items), step, done: "0" },
        }
      : {
          label: `${sent.get("vendor")} : ${verb}`,
          action: "/app/suivi",
          data: { quote: String(sent.get("quote")), vendor: String(sent.get("vendor")), step, done: "0" },
        };
  });
  const keys = useMemo(() => new Set(rows.map(keyOf)), [rows]);
  // Une commande passée à l'étape suivante sort de la sélection.
  useEffect(() => {
    setSelected((s) => {
      const kept = new Set([...s].filter((k) => keys.has(k)));
      return kept.size === s.size ? s : kept;
    });
  }, [keys]);
  const toggle = (ks: string[], on: boolean) =>
    setSelected((s) => {
      const next = new Set(s);
      for (const k of ks) on ? next.add(k) : next.delete(k);
      return next;
    });
  const all = rows.length > 0 && rows.every((r) => selected.has(keyOf(r)));
  const some = rows.some((r) => selected.has(keyOf(r)));
  const picked = rows.filter((r) => selected.has(keyOf(r)));
  return (
    <>
      {/* Téléphone : sans en-tête, « Tout sélectionner » et « Trier » au-dessus des cartes. */}
      <div className="flex items-center justify-between gap-3 border-b border-border pb-2 sm:hidden">
        <label className="flex min-h-10 items-center gap-3 text-sm">
          <Checkbox
            className={HIT}
            checked={all ? true : some ? "indeterminate" : false}
            onCheckedChange={(v) => toggle(rows.map(keyOf), v === true)}
          />
          Tout sélectionner
        </label>
        <SortSheet sort={sort} always />
      </div>
      <table
        className="w-full caption-bottom text-sm max-sm:block"
        aria-label={view === "en-route" ? "Commandes en route" : "Commandes à passer"}
      >
        <Head
          cells={
            <>
              <TableHead className="w-10 pr-0">
                <Checkbox
                  className={HIT}
                  checked={all ? true : some ? "indeterminate" : false}
                  onCheckedChange={(v) => toggle(rows.map(keyOf), v === true)}
                  aria-label="Tout sélectionner"
                />
              </TableHead>
              <TableHead className="w-40 text-muted-foreground">Marque</TableHead>
              <TableHead className="text-muted-foreground">Projet</TableHead>
              <SortHeader ui column="date" sort={sort} className="w-44 text-muted-foreground max-[1179px]:hidden">
                {view === "en-route" ? "Commandé" : "Contresigné"}
              </SortHeader>
              <SortHeader ui column="montant" sort={sort} className="lt-num w-36 text-right text-muted-foreground">
                {AMOUNT}
              </SortHeader>
              <TableHead className="w-44">
                <span className="sr-only">Action</span>
              </TableHead>
            </>
          }
        />
        {rows.map((r) => (
          <BrandRow
            key={keyOf(r)}
            r={r}
            view={view}
            checked={selected.has(keyOf(r))}
            toggle={toggle}
            onMark={setAsking}
          />
        ))}
      </table>
      {picked.length > 0 && (
        <BulkBar rows={picked} view={view} onClear={() => setSelected(new Set())} onMark={setAsking} />
      )}
      {asking && (
        <MarkOrderedDialog
          orders={asking.map((r) => ({ quoteId: r.p.quoteId, brand: r.b, project: r.p.number ?? r.p.title }))}
          fetcher={f}
          step={step}
          onClose={() => setAsking(null)}
        />
      )}
    </>
  );
}

function ProjectList({ projects, sort, delivered }: { projects: ProjectOrders[]; sort: Sort; delivered: boolean }) {
  // Sélection multiple dans la vue En boutique, comme À commander et En
  // route (relecture 7, défaut 13) ; les livrés sont l'historique.
  const selectable = !delivered;
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const f = useFetcher<{ ok?: string; error?: string }>();
  useUndoAfter(f, (sent): UndoAction | null => {
    if (sent.get("done") !== "1") return null;
    const quotes = String(sent.get("quotes") ?? "[]");
    const n = (JSON.parse(quotes) as unknown[]).length;
    return {
      label: `${n} projet${n > 1 ? "s" : ""} marqué${n > 1 ? "s" : ""} livré${n > 1 ? "s" : ""}`,
      action: "/app/suivi",
      data: { quotes, step: "delivered", done: "0" },
    };
  });
  const ids = useMemo(() => new Set(projects.map((p) => p.quoteId)), [projects]);
  useEffect(() => {
    setSelected((s) => {
      const kept = new Set([...s].filter((k) => ids.has(k)));
      return kept.size === s.size ? s : kept;
    });
  }, [ids]);
  const toggle = (ks: number[], on: boolean) =>
    setSelected((s) => {
      const next = new Set(s);
      for (const k of ks) on ? next.add(k) : next.delete(k);
      return next;
    });
  const all = projects.length > 0 && projects.every((p) => selected.has(p.quoteId));
  const some = projects.some((p) => selected.has(p.quoteId));
  const picked = projects.filter((p) => selected.has(p.quoteId));
  const deliver = () =>
    f.submit(
      { quotes: JSON.stringify(picked.map((p) => p.quoteId)), step: "delivered", done: "1" },
      { method: "post", action: "/app/suivi" },
    );
  return (
    <>
      <div className={cn("flex items-center gap-3 border-b border-border pb-2 sm:hidden", selectable ? "justify-between" : "justify-end")}>
        {selectable && (
          <label className="flex min-h-10 items-center gap-3 text-sm">
            <Checkbox
              className={HIT}
              checked={all ? true : some ? "indeterminate" : false}
              onCheckedChange={(v) => toggle(projects.map((p) => p.quoteId), v === true)}
            />
            Tout sélectionner
          </label>
        )}
        <SortSheet sort={sort} always />
      </div>
      {/* Mêmes colonnes, au même endroit, que « À commander » et « En route » :
          Marque(s), Projet, Date, Montant, Action (relecture 3, défaut 28). */}
      <table className="w-full caption-bottom text-sm max-sm:block" aria-label={delivered ? "Projets livrés" : "Projets en boutique"}>
        <Head
          cells={
            <>
              {selectable ? (
                <TableHead className="w-10 pr-0">
                  <Checkbox
                    className={HIT}
                    checked={all ? true : some ? "indeterminate" : false}
                    onCheckedChange={(v) => toggle(projects.map((p) => p.quoteId), v === true)}
                    aria-label="Tout sélectionner"
                  />
                </TableHead>
              ) : (
                <td className="w-10 p-0" aria-hidden="true" />
              )}
              <TableHead className="w-40 text-muted-foreground">Marques</TableHead>
              <TableHead className="text-muted-foreground">Projet</TableHead>
              <SortHeader ui column="date" sort={sort} className="w-44 text-muted-foreground max-[1179px]:hidden">
                {delivered ? "Livré" : "Contresigné"}
              </SortHeader>
              <SortHeader ui column="montant" sort={sort} className="lt-num w-36 text-right text-muted-foreground">
                {AMOUNT}
              </SortHeader>
              <TableHead className="w-44">
                <span className="sr-only">Action</span>
              </TableHead>
            </>
          }
        />
        <tbody className="max-sm:block">
          {projects.map((p) => {
            const date = p.deliveredAt ?? p.since;
            const checked = selected.has(p.quoteId);
            return (
              <tr
                key={p.quoteId}
                data-state={checked ? "selected" : undefined}
                className={cn(
                  "group/row border-b border-border transition-colors last:border-b-0 hover:bg-muted/50 data-[state=selected]:bg-accent/50 max-sm:grid max-sm:gap-x-3 max-sm:gap-y-2 max-sm:py-3",
                  selectable ? "max-sm:grid-cols-[1.5rem_minmax(0,1fr)_auto]" : "max-sm:grid-cols-[minmax(0,1fr)_auto]",
                )}
              >
                {selectable ? (
                  <td className="w-10 p-2 pr-0 align-top max-sm:row-span-3 max-sm:p-0 max-sm:pt-0.5">
                    <Checkbox
                      className={HIT}
                      checked={checked}
                      onCheckedChange={(v) => toggle([p.quoteId], v === true)}
                      aria-label={`Sélectionner ${p.number ?? p.title}`}
                    />
                  </td>
                ) : (
                  <td className="w-10 p-0 max-sm:hidden" aria-hidden="true" />
                )}
                <td className="w-40 p-2 align-top font-medium [overflow-wrap:anywhere] max-sm:row-start-1 max-sm:p-0">
                  {p.brands.map((b) => b.vendor).join(" · ")}
                </td>
                <td className={cn("p-2 align-top max-sm:row-start-2 max-sm:p-0", selectable ? "max-sm:col-span-2 max-sm:col-start-2" : "max-sm:col-span-2")}>
                  <ProjectLink p={p} date={date} />
                </td>
                <td className="w-44 p-2 align-top whitespace-nowrap text-muted-foreground max-[1179px]:hidden">
                  {date ? orderDay(date) : "—"}
                </td>
                <td className="w-36 p-2 text-right align-top font-medium tabular-nums max-sm:row-start-1 max-sm:w-auto max-sm:p-0">
                  {money(p.net)}
                </td>
                <td className={cn("w-44 p-2 align-top max-sm:p-0 [&_.orders-controls]:m-0 [&_.orders-controls]:p-0 [&_.orders-row]:m-0 [&_.orders-row]:min-h-0 [&_.orders-row]:items-start [&_.orders-row]:p-0 sm:[&_.orders-row]:justify-end", selectable ? "max-sm:col-span-2 max-sm:col-start-2" : "max-sm:col-span-2")}>
                  <DeliveredControl quoteId={p.quoteId} deliveredAt={p.deliveredAt} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {selectable && picked.length > 0 && (
        <div
          role="region"
          aria-label="Actions sur la sélection"
          className="sticky bottom-[calc(var(--tabs-h)+1rem)] z-10 mx-auto mt-4 flex w-fit max-w-full flex-wrap items-center gap-3 rounded-lg border border-border bg-background p-2 pl-4 shadow-lg"
        >
          <span className="text-sm tabular-nums">
            {picked.length} sélectionné{picked.length > 1 ? "s" : ""} · {money(picked.reduce((n, p) => n + p.net, 0))} prix public HTVA
          </span>
          <Button type="button" variant="ghost" size="sm" onClick={() => setSelected(new Set())}>
            Désélectionner
          </Button>
          <Button type="button" size="sm" disabled={f.state !== "idle"} onClick={deliver}>
            Marquer livré
          </Button>
        </div>
      )}
      {f.data?.error && (
        <p className="error mt-2" role="alert">
          {f.data.error}
        </p>
      )}
    </>
  );
}

export default function Orders() {
  const { projects, shopifyError, view, project, deliveredTotal, deliveredShown } =
    useLoaderData<typeof loader>();
  const navigate = useNavigate();
  const counts: Record<View, number> = {
    "a-commander": rowsFor(projects, "a-commander").length,
    "en-route": rowsFor(projects, "en-route").length,
    "a-livrer": projects.filter((p) => !p.deliveredAt && p.progress.step === "arrived").length,
    // Constat 76 : compté sur l'ensemble, même si seuls les plus récents s'affichent.
    livres: deliveredTotal,
  };
  const base = project ? `?projet=${project}&` : "?";
  // Tri dans l'adresse (constat 5) : par défaut, la plus ancienne d'abord.
  const sort = useSort({ key: "date", dir: "asc" });
  const rows = sortRows(rowsFor(projects, view), sort, (r, key) =>
    key === "montant" ? brandNet(r.b) : dateOf(r.p, r.b),
  );
  const toDeliver = sortRows(
    view === "a-livrer"
      ? projects.filter((p) => !p.deliveredAt && p.progress.step === "arrived")
      : view === "livres"
        ? projects.filter((p) => p.deliveredAt)
        : [],
    sort,
    (p, key) => (key === "montant" ? p.net : dateOf(p)),
  );
  // Titre et phrase dans chaque état vide, comme les autres écrans
  // (relecture 8, défaut 11).
  const empty: Record<View, [string, string]> = {
    "a-commander": ["Rien à commander", "Les marques des devis contresignés arrivent ici"],
    "en-route": ["Aucune commande en route", "Les commandes passées aux marques arrivent ici"],
    "a-livrer": ["Aucun projet en boutique", "Les projets arrivés au complet attendent ici leur livraison"],
    livres: ["Aucun projet livré", "Les projets livrés au client restent ici"],
  };
  return (
    <main id="contenu" className="workspace orders-page">
      <header className="list-header">
        <div>
          <h1>Commandes</h1>
        </div>
      </header>
      {project && (
        <p className="notice">
          Un seul projet. <Link to={`?vue=${view}`}>Tous les projets</Link>
        </p>
      )}
      {shopifyError && (
        <p className="notice">
          Shopify n’a pas répondu : des lignes anciennes sont « Sans marque ».
        </p>
      )}
      <Tabs
        value={view}
        onValueChange={(v) => navigate(`${base}vue=${v}`, { preventScrollReset: true })}
        activationMode="manual"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <TabsList aria-label="Étape" className="max-w-full justify-start overflow-x-auto">
            {VIEWS.map((v) => (
              <TabsTrigger key={v.key} value={v.key}>
                {v.label}
                <TabCount>{counts[v.key]}</TabCount>
              </TabsTrigger>
            ))}
          </TabsList>
          {/* Sous 1180 px, la colonne de date se retire : son tri passe dans
              « Trier », comme sur Devis (relecture 8, défaut 1). */}
          <span className="hidden sm:max-[1179px]:inline-flex">
            <SortSheet sort={sort} always />
          </span>
        </div>
        {VIEWS.map((v) => (
          <TabsContent key={v.key} value={v.key} className="mt-4">
            {v.key !== view ? null : v.key === "a-commander" || v.key === "en-route" ? (
              rows.length ? (
                <BrandList key={v.key} rows={rows} view={v.key} sort={sort} />
              ) : (
                <EmptyState icon={<PackageIcon />} title={empty[v.key][0]} description={empty[v.key][1]} />
              )
            ) : (
              <>
                {v.key === "livres" && deliveredTotal > deliveredShown && (
                  <p className="mb-2 text-sm text-muted-foreground">
                    Les {deliveredShown} livraisons les plus récentes sur {deliveredTotal}
                  </p>
                )}
                {toDeliver.length ? (
                  <ProjectList projects={toDeliver} sort={sort} delivered={v.key === "livres"} />
                ) : (
                  <EmptyState icon={<PackageIcon />} title={empty[v.key][0]} description={empty[v.key][1]} />
                )}
              </>
            )}
          </TabsContent>
        ))}
      </Tabs>
    </main>
  );
}
