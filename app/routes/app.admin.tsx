import { Link, useLoaderData, type LoaderFunctionArgs } from "react-router";
import { OpenIssuesSection } from "../components/dashboard/OpenIssues";
import { SupplierOrdersSection } from "../components/dashboard/SupplierOrders";
import { duration, WINDOW_DAYS } from "../domain/activity";
import { pageTitle } from "../domain/brand";
import { orderCounts, ORDER_VIEWS } from "../domain/orders";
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
  const [orders, purchases, issues, recent] = await Promise.all([
    loadOrders(c.shop, c.admin, { delivered: 0 }),
    supplierPurchases(c.demo),
    openIssues(c.shop),
    recentProjects(c.shop),
  ]);
  return {
    demo: c.demo,
    counts: orderCounts(orders.projects, orders.deliveredTotal),
    supplier: supplierSummary(purchases, orders.projects),
    issues,
    recent,
  };
}

export default function Administration() {
  const { counts, demo, supplier, issues, recent } = useLoaderData<typeof loader>();
  const { t, stamp } = useT();
  return (
    <main className="workspace">
      <header className="dash-head">
        <h1>{t("Administration")}</h1>
        {demo && <span className="demo-ribbon">{t("Démonstration · données et délais fictifs")}</span>}
        <Link className="button primary" to="/app/a-facturer">{t("À facturer")}</Link>
      </header>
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
      <SupplierOrdersSection block={supplier} />
    </main>
  );
}
