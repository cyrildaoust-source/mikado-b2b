import { useEffect, useMemo, useState } from "react";
import {
  Link,
  useFetcher,
  useLoaderData,
  useNavigate,
  type LoaderFunctionArgs,
  type ShouldRevalidateFunctionArgs,
} from "react-router";
import { ChevronRightIcon } from "lucide-react";
import { HEAD_CELL, onlySortChanged, SortLabel, SortSheet, sortRows, useSort, type Sort } from "../components/lists/Sort";
import { context, isExternal, requireAdmin } from "../services/context.server";
import { loadOrders, type ProjectOrders } from "../services/orders.server";
import { loadPurchases } from "../services/supplier-orders.server";
import { brandItems, brandNet, brandStep, type BrandOrderView } from "../domain/orders";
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
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "~/components/ui/collapsible";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs";
import { cn } from "~/lib/utils";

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

/** Lien court vers le projet : son numéro, le titre en infobulle et en sous-ligne. */
function ProjectLink({ p }: { p: ProjectOrders }) {
  return (
    <span className="grid min-w-0">
      <Link to={`/app/quotes/${p.quoteId}`} className="inline-flex min-h-6 w-fit items-center whitespace-nowrap font-medium" title={`${p.number ?? ""} · ${p.title}`}>
        {p.number ?? `#${p.quoteId}`}
      </Link>
      <span className="truncate text-xs text-muted-foreground" title={p.title}>
        {p.title}
      </span>
    </span>
  );
}

/** Colonnes communes de la liste (ordinateur) ; sous 640 px, une carte. */
const GRID =
  "grid items-center gap-x-4 gap-y-2 sm:grid-cols-[1rem_minmax(0,1.1fr)_minmax(0,1fr)_6.5rem_7.5rem_10.5rem] grid-cols-[1rem_minmax(0,1fr)_auto]";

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
  const items = brandItems(b);
  const ordered = brandStep(b) === "ordered";
  return (
    <Collapsible asChild>
      <li className={cn("border-b border-border py-3 last:border-b-0", checked && "bg-accent/50")}>
        <div className={GRID}>
          <Checkbox
            checked={checked}
            onCheckedChange={(v) => toggle([keyOf(r)], v === true)}
            aria-label={`Sélectionner ${b.vendor}, ${p.number ?? p.title}`}
          />
          <span className="grid min-w-0">
            <span className="truncate font-medium" title={b.vendor}>
              {b.vendor}
            </span>
            <CollapsibleTrigger asChild>
              <Button
                type="button"
                variant="link"
                className="h-auto w-fit gap-1 p-0 has-[>svg]:px-0 text-xs text-muted-foreground [&[data-state=open]>svg]:rotate-90"
              >
                <ChevronRightIcon className="size-3 transition-transform" aria-hidden="true" />
                {items} article{items > 1 ? "s" : ""}
                <span className="sr-only"> de {b.vendor} pour {p.number ?? p.title}</span>
              </Button>
            </CollapsibleTrigger>
          </span>
          <span className="col-start-2 row-start-2 min-w-0 sm:col-start-auto sm:row-start-auto">
            <ProjectLink p={p} />
          </span>
          <span className="hidden text-sm text-muted-foreground sm:block">
            {ordered && b.orderedAt ? (
              <>
                <span className="block whitespace-nowrap">{orderDay(b.orderedAt)}</span>
                {b.reference && (
                  <span className="block text-xs [overflow-wrap:anywhere]">
                    réf. {b.reference}
                  </span>
                )}
              </>
            ) : p.since ? (
              <span className="whitespace-nowrap">{orderDay(p.since)}</span>
            ) : (
              "—"
            )}
          </span>
          <span className="text-right font-medium tabular-nums max-sm:col-start-3 max-sm:row-start-1">{money(brandNet(b))}</span>
          <span className="flex justify-end max-sm:col-start-3 max-sm:row-start-2 [&_.orders-controls]:m-0 [&_.orders-row]:m-0 [&_.orders-row]:justify-end">
            {b.link === "offline" ? (
              // Défaut 14 : bouton secondaire, la référence et la date se demandent dans la fenêtre.
              <Button type="button" variant="outline" size="sm" onClick={() => onMark([r])}>
                {ordered ? "Marquer arrivé" : "Marquer commandé"}
              </Button>
            ) : (
              <BrandControls quoteId={p.quoteId} brand={b} compact />
            )}
          </span>
        </div>
        <CollapsibleContent className="pt-3 sm:pl-8">
          <div className="rounded-md bg-muted/40 p-3 text-sm">
            <BrandDetail quoteId={p.quoteId} brand={b} />
            {p.access.length > 0 && (
              <p className="mt-2 text-xs text-muted-foreground">Accès : {p.access.join(" · ")}</p>
            )}
            {view === "a-commander" && (p.customer || p.owner) && (
              <p className="mt-2 text-xs text-muted-foreground">{[p.customer, p.owner].filter(Boolean).join(" · ")}</p>
            )}
          </div>
        </CollapsibleContent>
      </li>
    </Collapsible>
  );
}

type Mark = (rows: Row[]) => void;

/** Barre d'actions groupées, à la sélection (W2 Outseta). */
function BulkBar({ rows, view, onClear, onMark }: { rows: Row[]; view: View; onClear: () => void; onMark: Mark }) {
  return (
    <div
      role="region"
      aria-label="Actions sur la sélection"
      className="sticky bottom-4 z-10 mx-auto mt-4 flex w-fit max-w-full flex-wrap items-center gap-3 rounded-lg border border-border bg-background p-2 pl-4 shadow-lg"
    >
      <span className="text-sm tabular-nums">
        {rows.length} sélectionnée{rows.length > 1 ? "s" : ""} · {money(rows.reduce((n, r) => n + brandNet(r.b), 0))} HTVA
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
      <div className={cn(GRID, HEAD_CELL, "border-b border-border pb-2")}>
        <Checkbox
          checked={all ? true : some ? "indeterminate" : false}
          onCheckedChange={(v) => toggle(rows.map(keyOf), v === true)}
          aria-label="Tout sélectionner"
        />
        <span>Marque</span>
        <span className="hidden sm:block">Projet</span>
        <span className="hidden sm:block">
          <SortLabel column="date" sort={sort}>{view === "en-route" ? "Commandé" : "Contresigné"}</SortLabel>
        </span>
        <span className="text-right max-sm:col-start-3">
          <SortLabel column="montant" sort={sort}>Montant HTVA</SortLabel>
        </span>
        <span className="hidden sm:block" aria-hidden="true" />
      </div>
      <ul className="m-0 list-none p-0" aria-label={view === "en-route" ? "Commandes en route" : "Commandes à passer"}>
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
      </ul>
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

const PROJECT_GRID = "grid items-center gap-x-4 gap-y-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_7.5rem_auto]";

function ProjectList({ projects, sort }: { projects: ProjectOrders[]; sort: Sort }) {
  return (
    <>
    <div className={cn(PROJECT_GRID, HEAD_CELL, "border-b border-border pb-2 max-sm:hidden")}>
      <span>Projet</span>
      <span>Marques</span>
      <span className="text-right">
        <SortLabel column="montant" sort={sort}>Montant HTVA</SortLabel>
      </span>
      <span>
        <SortLabel column="date" sort={sort}>Date</SortLabel>
      </span>
    </div>
    <ul className="m-0 list-none p-0">
      {projects.map((p) => (
        <li
          key={p.quoteId}
          className={cn(PROJECT_GRID, "border-b border-border py-3 last:border-b-0")}
        >
          <ProjectLink p={p} />
          <span className="truncate text-sm text-muted-foreground" title={p.brands.map((b) => b.vendor).join(" · ")}>
            {p.brands.map((b) => b.vendor).join(" · ")}
          </span>
          <span className="font-medium tabular-nums sm:text-right">{money(p.net)}</span>
          <span className="[&_.orders-controls]:m-0 [&_.orders-row]:m-0 sm:[&_.orders-row]:justify-end">
            <DeliveredControl quoteId={p.quoteId} deliveredAt={p.deliveredAt} />
          </span>
        </li>
      ))}
    </ul>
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
  const empty: Record<View, string> = {
    "a-commander": "Rien à commander",
    "en-route": "Aucune commande en route",
    "a-livrer": "Aucun projet en boutique",
    livres: "Aucun projet livré",
  };
  return (
    <main className="workspace orders-page">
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
                <span className="text-muted-foreground tabular-nums">{counts[v.key]}</span>
              </TabsTrigger>
            ))}
          </TabsList>
          <SortSheet sort={sort} />
        </div>
        {VIEWS.map((v) => (
          <TabsContent key={v.key} value={v.key} className="mt-4">
            {v.key !== view ? null : v.key === "a-commander" || v.key === "en-route" ? (
              rows.length ? (
                <BrandList key={v.key} rows={rows} view={v.key} sort={sort} />
              ) : (
                <p className="py-6 text-sm text-muted-foreground">{empty[v.key]}</p>
              )
            ) : (
              <>
                {v.key === "livres" && deliveredTotal > deliveredShown && (
                  <p className="mb-2 text-sm text-muted-foreground">
                    Les {deliveredShown} livraisons les plus récentes sur {deliveredTotal}
                  </p>
                )}
                {toDeliver.length ? (
                  <ProjectList projects={toDeliver} sort={sort} />
                ) : (
                  <p className="py-6 text-sm text-muted-foreground">{empty[v.key]}</p>
                )}
              </>
            )}
          </TabsContent>
        ))}
      </Tabs>
    </main>
  );
}
