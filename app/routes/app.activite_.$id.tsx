import { StatusBadge } from "~/components/StatusBadge";
import { Link, useLoaderData, type LoaderFunctionArgs } from "react-router";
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
  Steps,
  date,
  hour,
  seen,
} from "../components/activity/Activity";
import { pageTitle } from "../domain/brand";
import { voirPlus } from "../lib/voir-plus";
import { VoirPlus } from "../components/VoirPlus";
import { adminJournal, architectQuotes } from "../services/journal.server";
import { Journal, LinkCell } from "../components/activity/Journal";
import { JOURNAL_DAYS, linkState } from "../domain/journal";
import { quoteSchema, totals } from "../domain/quote";
import { money } from "../domain/format";
import { commercialStatus } from "../domain/quote-status";

export const meta = ({ data }: { data?: { user: { name: string } } }) => [
  { title: pageTitle(`${data?.user.name ?? "Activité"} · Activité`) },
];

export async function loader({ request, params }: LoaderFunctionArgs) {
  const c = await context(request);
  requireAdmin(c);
  const id = Number(params.id);
  // Quatre listes paginées (« Voir plus », 14/12/2026), chacune sa tranche.
  const url = new URL(request.url);
  const pages = {
    projects: voirPlus(url, "devis"),
    journal: voirPlus(url, "journal"),
    visits: voirPlus(url, "visites", 20),
    incidents: voirPlus(url, "incidents", 10),
  };
  const detail = Number.isSafeInteger(id)
    ? await activityDetail(c.shop, id, new Date(), {
        visits: pages.visits.take,
        incidents: pages.incidents.take,
      })
    : null;
  if (!detail) throw new Response("Architecte introuvable", { status: 404 });
  const [journal, quotes] = await Promise.all([
    adminJournal(c.shop, { userId: id, limit: Infinity }),
    architectQuotes(c.shop, id, pages.projects.take, detail.user.house ? [...detail.projectTimes.keys()] : []),
  ]);
  const projects = pages.projects.cut(quotes);
  const { projectTimes, ...profile } = detail;
  return {
    ...profile,
    visits: pages.visits.cut(detail.visits),
    incidents: pages.incidents.cut(detail.incidents),
    journal: pages.journal.cut(journal.entries, journal.entries.length),
    projects: {
      ...projects,
      items: projects.items.map((q) => ({
        id: q.id,
        title: q.title,
        number: q.number,
        customer: q.customer,
        status: commercialStatus(q),
        total: totals(quoteSchema.parse(JSON.parse(q.state))).total,
        link: linkState(q.shares),
        time: projectTimes.get(q.id) ?? null,
      })),
    },
  };
}

const INCIDENT: ReadonlyMap<string, string> = new Map(Object.entries({
  error: "Page d'erreur",
  login_failed: "Échec de connexion",
}));

export default function ArchitectActivity() {
  const d = useLoaderData<typeof loader>();
  return (
    <main className="workspace activity-page">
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

      <div className="dash-stats activity-stats">
        <div className="dash-stat">
          <span>Dernière visite</span>
          <strong className="activity-stat-text">{seen(d.lastSeen)}</strong>
          <small>
            {d.logins} connexion{d.logins > 1 ? "s" : ""} en {WINDOW_DAYS} jours
          </small>
        </div>
        <div className="dash-stat">
          <span>Visites</span>
          <strong>{d.visits30}</strong>
          <small>en {WINDOW_DAYS} jours</small>
        </div>
        <div className="dash-stat">
          <span>Temps estimé</span>
          <strong>{d.time ? duration(d.time) : "0 min"}</strong>
          {d.visits30 > 0 && <small>{duration(d.average)} par visite</small>}
        </div>
        <div className="dash-stat">
          <span>Devis</span>
          <strong>{d.quotes}</strong>
          <small>créés depuis l'ouverture</small>
        </div>
      </div>

      <section className="dash-section" aria-labelledby="act-projects">
        <div className="dash-section-head">
          <h2 id="act-projects">Ses devis</h2>
          <p className="muted">Estimation sur {WINDOW_DAYS} jours d’après les visites du devis, du mood board et du carnet.</p>
        </div>
        {d.projects.items.length ? (
          <table className="dash-table activity-projects">
            <thead>
              <tr>
                <th>Projet</th>
                <th>Étape</th>
                <th>Lien client</th>
                <th>Temps estimé</th>
                <th>Total HTVA</th>
              </tr>
            </thead>
            <tbody>
              {d.projects.items.map((q) => (
                <tr key={q.id}>
                  <td data-label="Projet">
                    <Link to={`/app/quotes/${q.id}`}>{q.title}</Link>
                    <small>{[q.customer, q.number].filter(Boolean).join(" · ")}</small>
                  </td>
                  <td data-label="Étape">{q.status}</td>
                  <td data-label="Lien client">
                    <LinkCell link={q.link} />
                  </td>
                  <td data-label="Temps estimé">{q.time ? duration(q.time) : "—"}</td>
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
        <VoirPlus page={d.projects} />
      </section>

      <section className="dash-section" aria-labelledby="act-journal">
        <div className="dash-section-head">
          <h2 id="act-journal">Fil d'activité</h2>
          <p className="muted">{JOURNAL_DAYS} derniers jours</p>
        </div>
        <Journal entries={d.journal.items} empty={`Rien ces ${JOURNAL_DAYS} derniers jours.`} />
        <VoirPlus page={d.journal} />
      </section>

      <div className="activity-columns">
        <section className="dash-section" aria-labelledby="act-path">
          <div className="dash-section-head">
            <h2 id="act-path">Parcours</h2>
            <Steps steps={d.steps} reached={d.reached} />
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

        <section className="dash-section" aria-labelledby="act-pages">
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

      <section className="dash-section" aria-labelledby="act-visits">
        <div className="dash-section-head">
          <h2 id="act-visits">Visites</h2>
          <p className="muted">
            Les plus récentes d'abord. Une visite s'arrête après 30 minutes sans
            activité ; la dernière page est celle où l'architecte a quitté.
          </p>
        </div>
        {d.visits.items.length ? (
          <table className="dash-table activity-visits">
            <thead>
              <tr>
                <th>Date</th>
                <th>Durée</th>
                <th>Appareil</th>
                <th>Pages</th>
                <th>Quittée sur</th>
              </tr>
            </thead>
            <tbody>
              {d.visits.items.map((v) => (
                <tr key={v.id}>
                  <td data-label="Date">
                    {date(v.startedAt)}
                    <small>{hour(v.startedAt)}</small>
                  </td>
                  <td data-label="Durée" className="dash-num">
                    {duration(v.ms)}
                  </td>
                  <td data-label="Appareil">{DEVICE_LABEL.get(v.device) || "—"}</td>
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
        <VoirPlus page={d.visits} />
      </section>

      {d.incidents.items.length > 0 && (
        <section className="dash-section" aria-labelledby="act-inc">
          <div className="dash-section-head">
            <h2 id="act-inc">Incidents</h2>
            <p className="muted">Pages d'erreur et connexions refusées.</p>
          </div>
          <ul className="activity-incidents">
            {d.incidents.items.map((x, i) => (
              <li key={i}>
                <StatusBadge tone={x.kind === "error" ? "critical" : "warning"}>
                  {INCIDENT.get(x.kind) || x.kind}
                </StatusBadge>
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
          <VoirPlus page={d.incidents} />
        </section>
      )}
    </main>
  );
}
