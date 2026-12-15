import { Count } from "~/components/ui/count";
import { Link } from "react-router";
import { screenIntl } from "../../i18n/core";
import { tidy } from "../../domain/typography";
import { money } from "../../domain/format";
import { Sparkline } from "../Sparkline";
import type {
  AdminKpis,
  AdminTodo,
  AdminTodoKind,
  Kpi,
} from "../../services/admin-home.server";

// Accueil de l'équipe (audit du 14/12/2026, constat 3, option A) : quatre
// chiffres avec leur courbe, puis une seule file « À faire ». Le reste vit
// dans les pages du menu.

const VERB: Record<AdminTodoKind, string> = {
  check: "Vérifier",
  late: "Relancer",
  invoice: "Facturer",
  order: "Commander",
  issue: "Répondre",
  deliver: "Livrer",
  access: "Accès",
  samples: "Échantillons",
  visit: "Visite",
};
const TONE: Partial<Record<AdminTodoKind, string>> = {
  // Retard : orange partout ; le rouge est réservé au destructif (défaut 20).
  check: "warning",
  late: "warning",
  issue: "warning",
};

function KpiCard({
  label,
  kpi,
  to,
  format = String,
  alert = false,
}: {
  label: string;
  kpi: Kpi;
  to: string;
  format?: (n: number) => string;
  alert?: boolean;
}) {
  return (
    <Link
      to={to}
      className={`dash-stat admin-kpi${alert && kpi.value ? " dash-stat-alert" : ""}`}
    >
      <span className="admin-kpi-label">{label}</span>
      <strong className="admin-kpi-value">{format(kpi.value)}</strong>
      <Sparkline values={kpi.trend} label="12 dernières semaines" />
    </Link>
  );
}

export function AdminHome({
  kpis,
  todos,
  receive,
  receiveUrl,
  error,
}: {
  kpis: AdminKpis;
  todos: AdminTodo[];
  receive: { count: number; missingTransfer: number } | null;
  receiveUrl: string;
  error?: string;
}) {
  const today = new Date().toLocaleDateString(screenIntl(), {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "Europe/Brussels",
  });
  return (
    <main className="workspace dashboard admin-home">
      <header className="admin-home-head">
        <h1>Accueil</h1>
        <p className="dash-date">{today}</p>
      </header>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <nav className="dash-stats admin-kpis" aria-label="Chiffres">
        <KpiCard
          label="Facturé ce mois (HTVA)"
          kpi={kpis.invoiced}
          to="/app/a-facturer"
          format={money}
        />
        <KpiCard
          label="À facturer"
          kpi={kpis.toInvoice}
          to="/app/a-facturer"
          format={money}
        />
        <KpiCard
          label="Contresignatures en retard"
          kpi={kpis.lateSignatures}
          to="/app/devis?status=accepted"
          alert
        />
        <KpiCard
          label="Envoyés sans réponse"
          kpi={kpis.unanswered}
          to="/app/devis?status=sent"
        />
      </nav>

      <section
        className="list-card dash-section admin-queue"
        aria-labelledby="admin-todo"
      >
        <h2 id="admin-todo">
          À faire
          {todos.length > 0 && <Count>{todos.length}</Count>}
        </h2>
        {todos.length ? (
          <ul className="dash-todo admin-todo">
            {todos.map((x) => (
              <li key={x.key}>
                <Link to={x.href} className={`admin-todo-row${TONE[x.kind] ? ` admin-todo-${TONE[x.kind]}` : ""}`}>
                  <span className="admin-todo-verb">{VERB[x.kind]}</span>
                  <span className="admin-todo-text">
                    <strong className="admin-todo-title" title={tidy(x.title)}>
                      {tidy(x.title)}
                    </strong>
                    {x.meta && <span className="admin-todo-meta">{x.meta}</span>}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="dash-empty">Rien à faire.</p>
        )}
        {receive && receive.count > 0 && (
          <a
            className="dash-note admin-receive"
            href={receiveUrl}
            target="_blank"
            rel="noreferrer"
          >
            {receive.count > 1
              ? `${receive.count} bons à recevoir dans Shopify`
              : "1 bon à recevoir dans Shopify"}
            {receive.missingTransfer > 0 &&
              ` · ${receive.missingTransfer} sans transfert`}
          </a>
        )}
      </section>
    </main>
  );
}
