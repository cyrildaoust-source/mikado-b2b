import { useState } from "react";
import { Link, useLoaderData, useSearchParams, type LoaderFunctionArgs } from "react-router";
import { ArrowDown, ArrowLeft, ArrowUp, ArrowUpDown, Package, Search } from "lucide-react";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "../components/ui/toggle-group";
import { ProjectPreview } from "../components/ProjectPreview";
import { duration } from "../domain/activity";
import { pageTitle } from "../domain/brand";
import { readKpiPeriod } from "../domain/trend";
import { useT } from "../i18n/react";
import { context, requireAdmin } from "../services/context.server";
import { statistics } from "../services/statistics.server";

export const meta = () => [{ title: pageTitle("Statistiques") }];
export const headers = () => ({ "Cache-Control": "private, no-store" });

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  requireAdmin(c);
  const days = new URL(request.url).searchParams.get("jours");
  return statistics(c.shop, days === "365" ? 365 : readKpiPeriod(days));
}

const labels = {
  quotes: "Devis modifiés", orders: "Commandes", units: "Unités", visits: "Visites", time: "Temps estimé", net: "Commandé HTVA",
};
type Metric = keyof typeof labels;
const tabs = { products: "Produits", brands: "Marques", architects: "Architectes" };
type View = keyof typeof tabs;

export default function Statistics() {
  const data = useLoaderData<typeof loader>();
  const { totals, days, since, now } = data;
  const { t, money, shortDate } = useT();
  const [, setSearch] = useSearchParams();
  const [view, setView] = useState<View>("products");
  const [unsold, setUnsold] = useState(false);
  const [search, setTerm] = useState("");
  const [limit, setLimit] = useState(20);
  const [sort, setSort] = useState<Metric>(totals.units ? "units" : "quotes");
  const [ascending, setAscending] = useState(false);
  const people = view === "architects";
  const metrics: Metric[] = people ? ["visits", "time", "quotes", "orders", "net"] : ["quotes", "orders", "units"];
  const term = search.trim().toLowerCase();
  const rows = data[view].filter((r) =>
    (!unsold || !r.orders) && (r.name + " " + r.detail).toLowerCase().includes(term),
  ).sort((a, b) => (ascending ? 1 : -1) * (a[sort] - b[sort]) || b.quotes - a.quotes || b.time - a.time || a.name.localeCompare(b.name));
  const max = rows.reduce((m, r) => Math.max(m, r[sort]), 0);
  const change = (next: View, without = false) => {
    setView(next);
    setUnsold(without);
    setSort(next === "architects" ? "visits" : without || !totals.units ? "quotes" : "units");
    setAscending(false);
    if (view !== next) setTerm("");
    setLimit(20);
  };
  return (
    <main className="workspace">
      <Link to="/app/admin" className="mb-3 inline-flex items-center gap-2 text-sm text-primary hover:underline">
        <ArrowLeft className="size-4" aria-hidden />{t("Administration")}
      </Link>
      <header className="dash-head">
        <div className="mr-auto">
          <h1>{t("Statistiques")}</h1>
          <p className="dash-today">Mikado Pro · {shortDate(since)} – {shortDate(now)}</p>
        </div>
        <ToggleGroup spacing={1} type="single" size="sm" aria-label={t("Période")} value={String(days)}
          onValueChange={(jours) => { if (jours) setSearch({ jours }, { preventScrollReset: true }); }}>
          {[7, 30, 90, 365].map((n) => (
            <ToggleGroupItem key={n} value={String(n)} aria-label={t("{n} jours", { n })}>{t("{n} j", { n })}</ToggleGroupItem>
          ))}
        </ToggleGroup>
      </header>
      <div className="dash-stats tabular-nums">
        <div className="dash-stat"><span>{t("Commandé HTVA")}</span><strong>{money(totals.net)}</strong></div>
        <div className="dash-stat"><span>{t("Commandes")}</span><strong>{totals.orders}</strong></div>
        <div className="dash-stat"><span>{t("Unités commandées")}</span><strong>{totals.units}</strong></div>
        <div className="dash-stat"><span>{t("Architectes actifs")}</span><strong>{totals.active}</strong></div>
      </div>
      <p className="my-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
        <span>{t("Devis modifiés")} · {totals.quotes}</span>
        <span>{t("Commandes facturées")} · {totals.invoiced}</span>
        <Link className="text-primary hover:underline" to="/app/a-facturer">{t("À facturer")} · {totals.orders - totals.invoiced}</Link>
      </p>
      {totals.skipped > 0 && <p className="notice" role="status">{t("Détail incomplet pour {n} documents illisibles.", { n: totals.skipped })}</p>}
      <nav className="mt-6 flex flex-wrap gap-x-4 border-b border-border" aria-label={t("Statistiques")}>
        {(Object.keys(tabs) as View[]).map((key) => (
          <button key={key} type="button" aria-pressed={key === view} onClick={() => change(key)}
            className="rounded-none border-0 border-b-2 border-transparent bg-transparent px-1 py-3 text-sm font-medium hover:bg-transparent hover:text-primary aria-pressed:border-primary aria-pressed:text-primary">
            {t(tabs[key])}
          </button>
        ))}
      </nav>
      <div className="my-4 flex flex-wrap items-center gap-3">
        <div className="relative w-full sm:max-w-xs">
          <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input className="pl-9" type="search" aria-label={t("Rechercher")} placeholder={t("Rechercher")} value={search}
            onChange={(e) => { setTerm(e.target.value); setLimit(20); }} />
        </div>
        {!people && <ToggleGroup spacing={1} type="single" size="sm" value={unsold ? "none" : "all"}
          onValueChange={(v) => { if (v) change(view, v === "none"); }} aria-label={t("Commandes")}>
          <ToggleGroupItem value="all">{t("Tous")}</ToggleGroupItem>
          <ToggleGroupItem value="none">{t("Sans commande")}</ToggleGroupItem>
        </ToggleGroup>}
        <span className="ml-auto text-sm text-muted-foreground" role="status">{t(tabs[view])} · {rows.length}</span>
      </div>
      <p className="mb-3 max-w-(--mesure) text-sm text-muted-foreground">
        {people
          ? t("Visites des architectes, hors équipe Mikado. Le temps est estimé entre le début et le dernier signe d’activité de chaque visite.")
          : t("Chaque référence compte une fois par devis modifié, variantes et options comprises. Seuls les choix confirmés comptent dans les commandes.")}
      </p>
      <div className="flex flex-wrap gap-2 border-y border-border py-2 md:justify-end">
        {metrics.map((key) => {
          const Icon = sort !== key ? ArrowUpDown : ascending ? ArrowUp : ArrowDown;
          return (
            <Button key={key} size="sm" variant={sort === key ? "secondary" : "ghost"} aria-pressed={sort === key}
              className={"max-w-full h-auto min-h-control aria-pressed:hover:bg-secondary " + (people ? "md:w-28 lg:w-36" : "md:w-36")}
              onClick={() => { setAscending(sort === key && !ascending); setSort(key); }}>
              {t(labels[key])}<Icon aria-hidden />
            </Button>
          );
        })}
      </div>
      <ol className="m-0 list-none divide-y divide-border p-0">
        {rows.slice(0, limit).map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-2 py-3 text-sm md:flex-nowrap">
            <div className="flex w-full min-w-0 items-center gap-3 md:flex-1">
              {view === "products" && <div className="shrink-0 [&_.project-preview]:size-12">{r.image ? <ProjectPreview images={[r.image]} /> : <Package aria-hidden className="size-12 rounded-md bg-muted p-3 text-muted-foreground" />}</div>}
              <div className="min-w-0 max-w-(--mesure) flex-1 wrap-anywhere">
                {people ? <Link to={"/app/activite/" + r.id} className="font-medium text-primary hover:underline">{r.name}</Link>
                  : <span className="font-medium">{r.name || t("Sans marque")}</span>}
                {r.detail && <div className="text-muted-foreground">{r.detail}</div>}
                {max > 0 && <div aria-hidden className="mt-2 h-1 max-w-xs overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full bg-primary" style={{ width: (100 * r[sort] / max) + "%" }} />
                </div>}
              </div>
            </div>
            {metrics.map((key) => (
              <div key={key} className={(people ? "md:w-28 lg:w-36" : "md:w-36") + " grow basis-1/4 text-center tabular-nums wrap-anywhere md:flex-none"}>
                <span className="block text-xs text-muted-foreground md:sr-only">{t(labels[key])}</span>
                <span className={sort === key ? "font-medium text-primary" : ""}>
                  {key === "net" ? money(r.net) : key === "time" ? r.time ? t(duration(r.time)) : "—" : r[key]}
                </span>
              </div>
            ))}
          </li>
        ))}
      </ol>
      {!rows.length && <p className="dash-empty">{t("Aucun résultat pour cette période et ces filtres.")}</p>}
      {rows.length > limit && <Button variant="outline" onClick={() => setLimit(limit + 20)}>{t("Voir plus")}</Button>}
      <p className="mt-6 max-w-(--mesure) text-sm text-muted-foreground">
        {t("Commandes Mikado Pro contresignées sur la période, y compris les commandes directes et celles de la boutique. Montants avant notes de crédit.")}
      </p>
    </main>
  );
}
