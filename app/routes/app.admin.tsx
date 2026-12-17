import { Link, useLoaderData, type LoaderFunctionArgs } from "react-router";
import { ChevronRight } from "lucide-react";
import { money } from "../domain/format";
import { Disclosure } from "../components/Disclosure";
import { ProjectPreview } from "../components/ProjectPreview";
import { useListPreview } from "../components/VoirPlus";
import { OpenIssuesSection } from "../components/dashboard/OpenIssues";
import { AdminHome } from "../components/dashboard/AdminHome";
import { Button } from "../components/ui/button";
import { adminKpis, adminTodos, groupAdminTodos, toReceive } from "../services/admin-home.server";
import { loadDashboard } from "../services/dashboard.server";
import { readKpiPeriod } from "../domain/trend";
import { voirPlus } from "../lib/voir-plus";
import { duration, WINDOW_DAYS } from "../domain/activity";
import { pageTitle } from "../domain/brand";
import { orderCounts, ORDER_VIEWS } from "../domain/order-status";
import { langOfMatches, translate } from "../i18n/core";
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
  const [orders, purchases, issues, recent, dashboard] = await Promise.all([
    loadOrders(c.shop, c.admin, { delivered: 0 }),
    supplierPurchases(c.demo),
    openIssues(c.shop),
    recentProjects(c.shop),
    loadDashboard(c.shop, null, c.admin, c.demo),
  ]);
  const [kpis, todos] = await Promise.all([
    adminKpis(c.shop, dashboard.counts.sent, now, readKpiPeriod(url.searchParams.get("jours"))),
    adminTodos(dashboard, issues, now),
  ]);
  const rows = groupAdminTodos(todos);
  const supplier = supplierSummary(purchases, orders.projects);
  return {
    demo: c.demo,
    counts: orderCounts(orders.projects, orders.deliveredTotal),
    daily: {
      supplier,
      receiving: toReceive(supplier),
      kpis,
      todos: voirPlus(url, "actions", 4).cut(rows, rows.length),
      today: now.toLocaleDateString("fr-BE", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Brussels" }),
      partial: dashboard.truncated || dashboard.shopifyError || orders.shopifyError,
    },
    issues,
    recent,
  };
}

export default function Administration() {
  const { counts, demo, daily, issues, recent } = useLoaderData<typeof loader>();
  const { t, stamp } = useT();
  const projects = useListPreview(recent, 3, recent.length);

  return (
    <main className="workspace">
      <header className="dash-head admin-head">
        <div>
          <h1>{t("Administration")}</h1>
          <p className="dash-today">{daily.today}</p>
        </div>
        {demo && <span className="demo-ribbon">{t("Démonstration · données et délais fictifs")}</span>}
        <Button asChild variant={daily.kpis.toInvoice.value ? "default" : "outline"}>
          <Link to="/app/a-facturer">
            {t("À facturer")} · {money(daily.kpis.toInvoice.value)} {t("HTVA")}
            <ChevronRight size={16} aria-hidden="true" />
          </Link>
        </Button>
      </header>
      <nav className="dash-stats operation-stages" aria-label={t("Commandes")}>
        {ORDER_VIEWS.map(({ key, label }) => {
          const count = counts[key];
          const unit = key === "a-commander" || key === "en-route"
            ? count === 1 ? t("commande") : t("commandes")
            : count === 1 ? t("projet") : t("projets");
          return (
            <Link className="dash-stat" data-pending={count && key !== "livres" ? "" : undefined} to={`/app/commandes?vue=${key}`} key={key}>
              <span>{t(label)} <ChevronRight size={16} aria-hidden="true" /></span>
              <span><strong>{count}</strong> {unit}</span>
            </Link>
          );
        })}
      </nav>
      <AdminHome {...daily} />
      {issues.length > 0 && (
        <Disclosure className="overview-panel" title={t("Problèmes à la livraison")} aside={issues.length}>
          <OpenIssuesSection issues={issues} />
        </Disclosure>
      )}
      <Disclosure className="overview-panel" id="admin-projects" title={t("Projets récents")}>
        <Link to="/app/activite">{t("Toute l’activité")}</Link>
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
