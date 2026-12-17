import { Link, useLoaderData, type LoaderFunctionArgs } from "react-router";
import { ArrowRight, ChartNoAxesColumn } from "lucide-react";
import { Disclosure } from "../components/Disclosure";
import { ProjectPreview } from "../components/ProjectPreview";
import { useListPreview } from "../components/VoirPlus";
import { OpenIssuesSection } from "../components/dashboard/OpenIssues";
import { AdminStatistics, AdminTasks, SupplierSummary } from "../components/dashboard/AdminHome";
import { Button } from "../components/ui/button";
import { adminKpis, adminTodos, groupAdminTodos, toReceive } from "../services/admin-home.server";
import { loadDashboard } from "../services/dashboard.server";
import { readKpiPeriod } from "../domain/trend";
import { voirPlus } from "../lib/voir-plus";
import { duration, WINDOW_DAYS } from "../domain/activity";
import { pageTitle } from "../domain/brand";
import { orderCounts, ORDER_VIEWS } from "../domain/order-status";
import { INTL, langOfMatches, translate } from "../i18n/core";
import { requestLang } from "../i18n/lang.server";
import { useT } from "../i18n/react";
import { recentProjects } from "../services/activity.server";
import { context, requireAdmin } from "../services/context.server";
import { openIssues } from "../services/delivery-issues.server";
import { loadOrders } from "../services/orders.server";
import { supplierPurchases, supplierSummary } from "../services/supplier-orders.server";

export const meta = ({ matches }: { matches: { id?: string; data?: unknown }[] }) => [
  { title: pageTitle(translate(langOfMatches(matches), "Administration")) },
];

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  requireAdmin(c);
  const now = new Date();
  const url = new URL(request.url);

  const [orders, purchases, issues, recent, dashboard, lang] = await Promise.all([
    loadOrders(c.shop, c.admin, { delivered: 0 }),
    supplierPurchases(c.demo),
    openIssues(c.shop),
    recentProjects(c.shop),
    loadDashboard(c.shop, null, c.admin, c.demo),
    requestLang(request),
  ]);

  const [kpis, todos] = await Promise.all([
    adminKpis(c.shop, dashboard.counts.sent, now, readKpiPeriod(url.searchParams.get("jours"))),
    adminTodos(dashboard, issues, { shop: c.shop, now, lang }),
  ]);

  const rows = groupAdminTodos(todos.items);
  const supplier = supplierSummary(purchases, orders.projects);

  return {
    demo: c.demo,
    showStats: url.searchParams.has("jours"),
    showRecent: url.searchParams.has("liste"),
    counts: orderCounts(orders.projects, orders.deliveredTotal),
    daily: {
      supplier,
      receiving: toReceive(supplier),
      kpis,
      totalActions: todos.items.length,
      todos: voirPlus(url, "actions", 3).cut(rows, rows.length),
      today: now.toLocaleDateString(INTL[lang], { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Brussels" }),
      partial: dashboard.truncated || dashboard.shopifyError || orders.shopifyError || todos.truncated,
    },
    issues,
    recent,
  };
}

export default function Administration() {
  const { counts, demo, daily, showStats, showRecent, issues, recent } = useLoaderData<typeof loader>();
  const { t, stamp, money } = useT();
  const projects = useListPreview(recent, 3, recent.length);
  return (
    <main className="workspace admin-panel">
      <header className="dash-head admin-head">
        <div className="mr-auto">
          <h1>{t("Administration")}</h1>
          <p className="dash-today hidden sm:block">{daily.today}</p>
        </div>
        {demo && <span className="demo-ribbon">{t("Démonstration · données fictives")}</span>}
        <Button asChild variant="outline">
          <Link to="/app/statistiques"><ChartNoAxesColumn aria-hidden />{t("Statistiques")}</Link>
        </Button>
        <Button asChild variant={daily.kpis.toInvoice.value > 0 ? "default" : "outline"} className="max-w-full wrap-anywhere">
          <Link to="/app/a-facturer">
            {t("À facturer (HTVA)")} · {money(daily.kpis.toInvoice.value)}
            <ArrowRight aria-hidden />
          </Link>
        </Button>
      </header>
      <nav className="dash-stats operation-stages" aria-label={t("Commandes")}>
        {ORDER_VIEWS.map(({ key, label }) => (
          <Link className="dash-stat" data-pending={counts[key] && key !== "livres" ? "" : undefined} to={`/app/commandes?vue=${key}`} key={key}>
            <span className="flex items-center justify-between gap-1">
              {t(label)} <ArrowRight className="size-4 shrink-0" aria-hidden />
            </span>
            <strong>{counts[key]}</strong>
            <span>
              {key === "a-commander" || key === "en-route"
                ? counts[key] === 1 ? t("Commande par marque") : t("Commandes par marque")
                : counts[key] === 1 ? t("Projet") : t("Projets")}
            </span>
          </Link>
        ))}
      </nav>
      <AdminTasks todos={daily.todos} total={daily.totalActions} late={daily.kpis.lateSignatures.value} partial={daily.partial} />
      {issues.length > 0 && (
        <Disclosure className="overview-panel" title={t("Problèmes à la livraison")} aside={issues.length}>
          <OpenIssuesSection issues={issues} />
        </Disclosure>
      )}
      <SupplierSummary receiving={daily.receiving} supplier={daily.supplier} />
      <Disclosure className="overview-panel" id="admin-daily" title={t("Indicateurs financiers")} defaultOpen={showStats}>
        <AdminStatistics kpis={daily.kpis} />
      </Disclosure>
      <Disclosure className="overview-panel" id="admin-recent" title={t("Projets récents")} defaultOpen={showRecent}>
        <div className="dash-section-head">
          <Link to="/app/activite">{t("Toute l’activité")}</Link>
        </div>
        {recent.length ? (
          <>
            <ul className="dash-todo-list">
              {projects.items.map((q) => (
                <li key={`${q.id}-${q.architect.id}`} className="dash-task">
                  <Link className="recent-project" to={`/app/quotes/${q.id}`}>
                    <ProjectPreview images={q.images} />
                    <strong>{q.title}</strong>
                  </Link>
                  <Link to={`/app/activite/${q.architect.id}`}>{q.architect.name}</Link>
                  <Disclosure title={<>{t("Détails")}<span className="visually-hidden"> {q.title}</span></>}>
                    <time dateTime={q.updatedAt.toISOString()}>{stamp(q.updatedAt)}</time>
                    <small>
                      {t("Temps estimé · {n} j", { n: WINDOW_DAYS })} · {q.time ? t(duration(q.time)) : "—"}
                    </small>
                  </Disclosure>
                </li>
              ))}
            </ul>
            {projects.toggle}
          </>
        ) : (
          <p className="dash-empty">{t("Aucun projet en cours.")}</p>
        )}
      </Disclosure>
    </main>
  );
}
