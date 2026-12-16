import { useT } from "../../i18n/react";
import { Link } from "react-router";
import { orderDay } from "../orders/OrderControls";

export type OpenIssue = {
  id: number;
  quoteId: number;
  number: string | null;
  title: string;
  owner: string;
  kindLabel: string;
  product: string;
  statusLabel: string;
  createdAt: string;
};

export function OpenIssuesSection({ issues }: { issues: OpenIssue[] }) {
  const { t, lang } = useT();
  if (!issues.length) return null;
  return (
    <section className="dash-section" aria-labelledby="dash-issues">
      <div className="dash-section-head">
        <h2 id="dash-issues">{t("Problèmes à la livraison")}</h2>
        <p className="muted">{t("Répondez depuis le devis pour prévenir l’architecte par e-mail.")}</p>
      </div>
      <table className="dash-table">
        <thead>
          <tr>
            <th>{t("Projet")}</th>
            <th>{t("Problème")}</th>
            <th>{t("Statut")}</th>
            <th>{t("Signalé")}</th>
          </tr>
        </thead>
        <tbody>
          {issues.map((i) => (
            <tr key={i.id}>
              <td data-label={t("Projet")}>
                <Link to={`/app/quotes/${i.quoteId}#issues-panel-title`}>
                  {i.number || i.title}
                </Link>
                <small>
                  {i.number ? `${i.title} · ` : ""}
                  {i.owner}
                </small>
              </td>
              <td data-label={t("Problème")}>
                {t(i.kindLabel)}
                {i.product && <small>{i.product}</small>}
              </td>
              <td data-label={t("Statut")}>{t(i.statusLabel)}</td>
              <td data-label={t("Signalé")}>{orderDay(lang, i.createdAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
