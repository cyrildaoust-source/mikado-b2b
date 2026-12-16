import { Link, useLoaderData, type LoaderFunctionArgs } from "react-router";
import { OpenIssuesSection } from "../components/dashboard/OpenIssues";
import { AdminHome } from "../components/dashboard/AdminHome";
import { Button } from "../components/ui/button";
import { adminKpis, adminTodos, toReceive } from "../services/admin-home.server";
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
  const supplier = supplierSummary(purchases, orders.projects);
  return {
    demo: c.demo,
    counts: orderCounts(orders.projects, orders.deliveredTotal),
    daily: {
      supplier,
      receiving: toReceive(supplier),
      kpis,
      todos: voirPlus(url, "actions").cut(todos, todos.length),
      today: now.toLocaleDateString("fr-BE", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Brussels" }),
      partial: dashboard.truncated || dashboard.shopifyError,
    },
    issues,
    recent,
  };
}

export default function Administration() {
  const { counts, demo, daily, issues, recent } = useLoaderData<typeof loader>();
  const { t, stamp } = useT();
  return (
    <main className="workspace">
      <header className="dash-head">
        <h1>{t("Administration")}</h1>
        {demo && <span className="demo-ribbon">{t("Démonstration · données et délais fictifs")}</span>}
        <Button asChild><Link to="/app/a-facturer">{t("À facturer")}</Link></Button>
      </header>
      <AdminHome {...daily} />
      <nav className="dash-stats" aria-label={t("Commandes")}>
        {ORDER_VIEWS.map(({ key, label }) => (
          <Link className="dash-stat" to={`/app/commandes?vue=${key}`} key={key}>
            <span>{t(label)}</span>
            <strong>{counts[key]}</strong>
          </Link>
        ))}
      </nav>
      <OpenIssuesSection issues={issues} />
      <section className="dash-section" aria-labelledby="admin-projects">
        <div className="dash-section-head">
          <h2 id="admin-projects">{t("Projets récents")}</h2>
          <Link to="/app/activite">{t("Toute l’activité")}</Link>
        </div>
        {recent.length ? (
          <table className="dash-table">
            <thead>
              <tr>
                <th>{t("Projet")}</th>
                <th>{t("Architecte")}</th>
                <th>{t("Temps estimé · {n} j", { n: WINDOW_DAYS })}</th>
              </tr>
            </thead>
            <tbody>
              {recent.map((q) => (
                <tr key={`${q.id}-${q.architect.id}`}>
                  <td>
                    <Link to={`/app/quotes/${q.id}`}>{q.title}</Link>
                    <small>{stamp(q.updatedAt)}</small>
                  </td>
                  <td data-label={t("Architecte")}>
                    <Link to={`/app/activite/${q.architect.id}`}>{q.architect.name}</Link>
                  </td>
                  <td data-label={t("Temps estimé · {n} j", { n: WINDOW_DAYS })} className="dash-num">
                    {q.time ? t(duration(q.time)) : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="dash-empty">{t("Aucun projet en cours.")}</p>
        )}
      </section>
    </main>
  );
}
