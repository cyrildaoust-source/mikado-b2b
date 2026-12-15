import { Link, useLoaderData, type LoaderFunctionArgs } from "react-router";
import { TableHead } from "~/components/ui/table";
import { KpiCard, KpiGrid } from "~/components/ui/kpi-card";
import { context, requireAdmin } from "../services/context.server";
import { activityDetail } from "../services/activity.server";
import {
  DEVICE_LABEL,
  WINDOW_DAYS,
  duration,
  pageLabel,
} from "../domain/activity";
import {
  SignalBadges,
  StepHalt,
  date,
  hour,
  seen,
} from "../components/activity/Activity";
import { pageTitle } from "../domain/brand";
import { adminJournal, architectQuotes } from "../services/journal.server";
import { Journal, LinkCell } from "../components/activity/Journal";
import { JOURNAL_DAYS, linkState } from "../domain/journal";
import { commercialStatus, money, quoteSchema, totals } from "../domain/quote";

export const meta = ({ data }: { data?: { user: { name: string } } }) => [
  { title: pageTitle(`${data?.user.name ?? "Activité"} · Activité`) },
];

export async function loader({ request, params }: LoaderFunctionArgs) {
  const c = await context(request);
  requireAdmin(c);
  const id = Number(params.id);
  const detail = Number.isSafeInteger(id)
    ? await activityDetail(c.shop, id)
    : null;
  if (!detail) throw new Response("Architecte introuvable", { status: 404 });
  const [journal, quotes] = await Promise.all([
    adminJournal(c.shop, { userId: id, limit: 40 }),
    architectQuotes(c.shop, id),
  ]);
  return {
    ...detail,
    journal: journal.entries,
    projects: quotes.map((q) => ({
      id: q.id,
      title: q.title,
      number: q.number,
      customer: q.customer,
      status: commercialStatus(q),
      total: totals(quoteSchema.parse(JSON.parse(q.state))).total,
      link: linkState(q.shares),
      updatedAt: q.updatedAt,
    })),
  };
}

const INCIDENT: Record<string, string> = {
  error: "Page d'erreur",
  login_failed: "Échec de connexion",
};

export default function ArchitectActivity() {
  const d = useLoaderData<typeof loader>();
  return (
    <main id="contenu" className="workspace activity-page">
      <nav className="activity-back">
        <Link to="/app/activite">← Activité</Link>
      </nav>
      <header className="list-header">
        <div>
          <h1>{d.user.name}</h1>
          <p>
            {[d.user.firm, d.user.email].filter(Boolean).join(" · ")}
            {!d.user.active && " · accès retiré"}
          </p>
        </div>
        <SignalBadges signals={d.signals} />
      </header>

      <KpiGrid className="activity-stats" label="Chiffres" rail>
        <KpiCard
          label="Dernière visite"
          value={seen(d.lastSeen)}
          foot={`${d.logins} connexion${d.logins > 1 ? "s" : ""} en ${WINDOW_DAYS} jours`}
        />
        <KpiCard label="Visites" value={d.visits30} zero={d.visits30 === 0} foot={`en ${WINDOW_DAYS} jours`} />
        <KpiCard
          label="Temps passé"
          value={d.time ? duration(d.time) : "0 min"}
          zero={!d.time}
          foot={d.visits30 ? `${duration(d.average)} par visite` : "aucune visite"}
        />
        <KpiCard label="Devis" value={d.quotes} zero={d.quotes === 0} foot="créés depuis l'ouverture" />
      </KpiGrid>

      <section className="list-card dash-section" aria-labelledby="act-projects">
        <div className="dash-section-head">
          <h2 id="act-projects">Ses devis</h2>
          <p className="muted">Où en est chaque projet, et ce que le client a fait du lien.</p>
        </div>
        {d.projects.length ? (
          <table className="dash-table activity-projects">
            <thead>
              <tr>
                <TableHead>Projet</TableHead>
                <TableHead>Étape</TableHead>
                <TableHead>Lien client</TableHead>
                <TableHead>Total HTVA</TableHead>
              </tr>
            </thead>
            <tbody>
              {d.projects.map((q) => (
                <tr key={q.id}>
                  <td data-label="Projet">
                    <Link to={`/app/quotes/${q.id}`}>{q.title}</Link>
                    <small>{[q.customer, q.number].filter(Boolean).join(" · ")}</small>
                  </td>
                  <td data-label="Étape">{q.status}</td>
                  <td data-label="Lien client">
                    <LinkCell link={q.link} />
                  </td>
                  <td data-label="Total HTVA" className="dash-num">
                    {money(q.total)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="dash-empty">Pas encore de devis.</p>
        )}
      </section>

      <section className="list-card dash-section" aria-labelledby="act-journal">
        <div className="dash-section-head">
          <h2 id="act-journal">Fil d'activité</h2>
          <p className="muted">{JOURNAL_DAYS} derniers jours</p>
        </div>
        <Journal entries={d.journal} empty={`Rien ces ${JOURNAL_DAYS} derniers jours.`} />
      </section>

      <div className="activity-columns">
        <section className="list-card dash-section" aria-labelledby="act-path">
          <div className="dash-section-head">
            <h2 id="act-path">Parcours</h2>
            <StepHalt halt={d.halt} />
          </div>
          <ol className="activity-timeline">
            {d.steps.map((s, i) => (
              <li
                key={s.key}
                className={
                  i < d.reached
                    ? "is-done"
                    : i === d.reached
                      ? "is-next"
                      : s.at
                        ? "is-skipped"
                        : undefined
                }
              >
                <span className="activity-dot" aria-hidden="true" />
                <span>{s.label}</span>
                <small>{s.at ? date(s.at) : i === d.reached ? "pas encore" : ""}</small>
              </li>
            ))}
          </ol>
        </section>

        <section className="list-card dash-section" aria-labelledby="act-pages">
          <div className="dash-section-head">
            <h2 id="act-pages">Pages les plus ouvertes</h2>
            <p className="muted">{WINDOW_DAYS} derniers jours</p>
          </div>
          {d.topPages.length ? (
            <ul className="activity-pages">
              {d.topPages.map((p) => (
                <li key={p.label}>
                  <span>{p.label}</span>
                  <span className="activity-funnel-track" aria-hidden="true">
                    <span
                      style={{
                        width: `${Math.round((p.count / d.topPages[0].count) * 100)}%`,
                      }}
                    />
                  </span>
                  <span className="dash-num">{p.count}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="dash-empty">Aucune page ouverte sur la période.</p>
          )}
        </section>
      </div>

      <section className="list-card dash-section" aria-labelledby="act-visits">
        <div className="dash-section-head">
          <h2 id="act-visits">Visites</h2>
          <p className="muted">
            Les 40 dernières. Une visite s'arrête après 30 minutes sans
            activité ; la dernière page est celle où l'architecte a quitté.
          </p>
        </div>
        {d.visits.length ? (
          <table className="dash-table activity-visits">
            <thead>
              <tr>
                <TableHead>Date</TableHead>
                <TableHead>Durée</TableHead>
                <TableHead>Appareil</TableHead>
                <TableHead>Pages</TableHead>
                <TableHead>Quittée sur</TableHead>
              </tr>
            </thead>
            <tbody>
              {d.visits.map((v) => (
                <tr key={v.id}>
                  <td data-label="Date">
                    {date(v.startedAt)}
                    <small>{hour(v.startedAt)}</small>
                  </td>
                  <td data-label="Durée" className="dash-num">
                    {duration(v.ms)}
                  </td>
                  <td data-label="Appareil">{DEVICE_LABEL[v.device] || "—"}</td>
                  <td data-label="Pages">
                    <span className="activity-trail">
                      {v.trail.length ? v.trail.join(" → ") : "—"}
                    </span>
                  </td>
                  <td data-label="Quittée sur">
                    {v.exit ? pageLabel(v.exit) : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="dash-empty">
            Aucune visite enregistrée. Le suivi commence à la première page
            ouverte après sa mise en ligne.
          </p>
        )}
      </section>

      {d.incidents.length > 0 && (
        <section className="list-card dash-section" aria-labelledby="act-inc">
          <div className="dash-section-head">
            <h2 id="act-inc">Incidents</h2>
            <p className="muted">Pages d'erreur et connexions refusées.</p>
          </div>
          <ul className="activity-incidents">
            {d.incidents.map((x, i) => (
              <li key={i}>
                <s-badge tone={x.kind === "error" ? "critical" : "warning"}>
                  {INCIDENT[x.kind] || x.kind}
                </s-badge>
                <span>
                  {x.kind === "error"
                    ? `${pageLabel(x.path)} · erreur ${x.detail || "inconnue"}`
                    : "mot de passe refusé"}
                </span>
                <small className="muted">
                  {date(x.at)} à {hour(x.at)}
                </small>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
