import { Link } from "react-router";
import { useLang } from "../../i18n/react";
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
  const lang = useLang();
  if (!issues.length) return null;
  return (
    <section className="list-card dash-section" aria-labelledby="dash-issues">
      <div className="dash-section-head">
        <h2 id="dash-issues">Problèmes à la livraison</h2>
        <p className="muted">
          Signalés par les architectes, pas encore réglés. Répondez depuis le devis :
          l'architecte reçoit un e-mail.
        </p>
      </div>
      <table className="dash-table">
        <thead>
          <tr>
            <th>Projet</th>
            <th>Problème</th>
            <th>Statut</th>
            <th>Signalé</th>
          </tr>
        </thead>
        <tbody>
          {issues.map((i) => (
            <tr key={i.id}>
              <td data-label="Projet">
                <Link to={`/app/quotes/${i.quoteId}#issues-panel-title`}>
                  {i.number || i.title}
                </Link>
                <small>
                  {i.number ? `${i.title} · ` : ""}
                  {i.owner}
                </small>
              </td>
              <td data-label="Problème">
                {i.kindLabel}
                {i.product && <small>{i.product}</small>}
              </td>
              <td data-label="Statut">{i.statusLabel}</td>
              <td data-label="Signalé">{orderDay(lang, i.createdAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
