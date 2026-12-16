import { useT } from "../../i18n/react";
import { Link } from "react-router";
import { orderDay } from "../orders/order-day";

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
      <ul className="record-list issue-stream">
        {issues.map((i) => (
          <li key={i.id}>
            <div>
              <Link to={`/app/quotes/${i.quoteId}#issues-panel-title`}>
                {i.number || i.title}
              </Link>
              <small>
                {i.number ? `${i.title} · ` : ""}
                {i.owner}
              </small>
            </div>
            <div>
              {t(i.kindLabel)}
              {i.product && <small>{i.product}</small>}
            </div>
            <div>{t(i.statusLabel)}</div>
            <div><span className="record-caption">{t("Signalé")}</span>{orderDay(lang, i.createdAt)}</div>
          </li>
        ))}
      </ul>
    </section>
  );
}
