import { Link } from "react-router";
import { TableHead } from "~/components/ui/table";
import { orderDay } from "../orders/OrderControls";

// Problèmes à la livraison encore ouverts (14/12/2026), sur l'accueil de
// l'équipe : un clic ouvre le devis, où se pose la réponse.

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
            <TableHead>Projet</TableHead>
            <TableHead>Problème</TableHead>
            <TableHead>Statut</TableHead>
            <TableHead>Signalé</TableHead>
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
              <td data-label="Signalé">{orderDay(i.createdAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
