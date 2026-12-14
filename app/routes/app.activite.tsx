import { Link, useLoaderData, type LoaderFunctionArgs } from "react-router";
import { context, requireAdmin } from "../services/context.server";
import { activityOverview } from "../services/activity.server";
import { WINDOW_DAYS, duration } from "../domain/activity";
import { Steps, StepHalt, SignalBadges, seen } from "../components/activity/Activity";
import { pageTitle } from "../domain/brand";
import { adminJournal } from "../services/journal.server";
import { JOURNAL_DAYS } from "../domain/journal";
import { Journal } from "../components/activity/Journal";
import { models3dUsage } from "../services/models3d-usage.server";
import { activityTrends } from "../services/admin-home.server";
import { Sparkline } from "../components/Sparkline";

export const meta = () => [{ title: pageTitle("Activité") }];

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  requireAdmin(c);
  const [overview, journal, models3d, trends] = await Promise.all([
    activityOverview(c.shop),
    adminJournal(c.shop),
    models3dUsage(c.shop, WINDOW_DAYS),
    activityTrends(c.shop),
  ]);
  return { ...overview, journal: journal.entries, models3d, trends };
}

export default function Activity() {
  const { rows, funnel: steps, totals, journal, losses, models3d, trends } = useLoaderData<typeof loader>();
  const active = rows.filter((r) => r.active);
  const retired = rows.filter((r) => !r.active);
  return (
    <main className="workspace activity-page">
      <header className="list-header">
        <div>
          <h1>Activité</h1>
          <p>Architectes, {WINDOW_DAYS} derniers jours.</p>
        </div>
      </header>

      {/* Constat 19 : une courbe sur 12 semaines sous chaque chiffre. */}
      <div className="dash-stats activity-stats admin-trend-stats">
        <div className="dash-stat">
          <span>Architectes venues</span>
          <strong>
            {totals.seen}
            <em> / {totals.accounts}</em>
          </strong>
          <Sparkline values={trends.seen} label="Par semaine, 12 semaines" />
        </div>
        <div className="dash-stat">
          <span>Visites</span>
          <strong>{totals.visits}</strong>
          <Sparkline values={trends.visits} label="Par semaine, 12 semaines" />
        </div>
        <div className="dash-stat">
          <span>Temps passé</span>
          <strong>{totals.time ? duration(totals.time) : "0 min"}</strong>
          <Sparkline values={trends.time} label="Par semaine, 12 semaines" />
        </div>
        <div className="dash-stat">
          <span>Devis créés</span>
          <strong>{totals.quotes}</strong>
          <Sparkline values={trends.quotes} label="Par semaine, 12 semaines" />
        </div>
      </div>

      <section className="list-card dash-section" aria-labelledby="act-journal">
        <div className="dash-section-head">
          <h2 id="act-journal">Fil d'activité</h2>
        </div>
        <Journal
          entries={journal}
          empty={`Rien ces ${JOURNAL_DAYS} derniers jours.`}
        />
      </section>

      <section className="list-card dash-section" aria-labelledby="act-funnel">
        <div className="dash-section-head">
          <h2 id="act-funnel">Parcours</h2>
        </div>
        {/* Constat 19 : barres horizontales ; la part perdue depuis l'étape
            précédente est hachurée. */}
        <ol className="admin-funnel">
          {steps.map((s, i) => {
            const pct = (n: number) =>
              totals.accounts ? Math.round((n / totals.accounts) * 100) : 0;
            const drop = i > 0 ? Math.max(0, steps[i - 1].count - s.count) : 0;
            return (
              <li key={s.key}>
                <span className="admin-funnel-label">{s.label}</span>
                <span className="admin-funnel-bar" aria-hidden="true">
                  <span className="admin-funnel-kept" style={{ width: `${pct(s.count)}%` }} />
                  {drop > 0 && (
                    <span className="admin-funnel-lost" style={{ width: `${pct(drop)}%` }} />
                  )}
                </span>
                <span className="admin-funnel-count">
                  {s.count}
                  <span className="muted"> / {totals.accounts}</span>
                  {drop > 0 && <span className="admin-funnel-drop"> −{drop}</span>}
                </span>
              </li>
            );
          })}
        </ol>
      </section>

      <section className="list-card dash-section" aria-labelledby="act-models">
        <div className="dash-section-head">
          <h2 id="act-models">pCon et fichiers 3D</h2>
        </div>
        <div className="dash-stats activity-stats">
          <div className="dash-stat">
            <span>Ouvertures pCon</span>
            <strong>{models3d.pconOpens}</strong>
          </div>
          <div className="dash-stat">
            <span>Demandes de fichiers</span>
            <strong>{models3d.requests}</strong>
          </div>
        </div>
        {models3d.pconByVendor.length > 0 && (
          <p className="dash-note">
            Par marque :{" "}
            {models3d.pconByVendor.map((v) => `${v.vendor} (${v.opens})`).join(", ")}
          </p>
        )}
      </section>

      {losses.all.total > 0 && (
        <section className="list-card dash-section" aria-labelledby="act-losses">
          <div className="dash-section-head">
            <h2 id="act-losses">Devis perdus</h2>
            <p className="muted">
              {losses.all.total} au total · {losses.recent.total} en {WINDOW_DAYS} jours
            </p>
          </div>
          <ol className="activity-funnel loss-funnel">
            {losses.all.reasons.map((r) => (
              <li key={r.key}>
                <span className="activity-funnel-label">{r.label}</span>
                <span className="activity-funnel-track" aria-hidden="true">
                  <span style={{ width: `${Math.round(r.share * 100)}%` }} />
                </span>
                <span className="activity-funnel-count">
                  {r.count}
                  <span className="muted"> / {losses.all.total}</span>
                </span>
                <span className="activity-funnel-drop">
                  {r.count ? `${Math.round(r.share * 100)} %` : ""}
                </span>
              </li>
            ))}
          </ol>
          <table className="dash-table loss-table">
            <thead>
              <tr>
                <th>Devis</th>
                <th>Architecte</th>
                <th>Motif</th>
                <th>Le</th>
              </tr>
            </thead>
            <tbody>
              {losses.latest.map((l) => (
                <tr key={l.id}>
                  <td data-label="Devis">
                    <Link to={`/app/quotes/${l.id}`}>{l.number || l.title}</Link>
                    {l.number && <small>{l.title}</small>}
                  </td>
                  <td data-label="Architecte">{l.owner}</td>
                  <td data-label="Motif">
                    {l.reason}
                    {l.note && <small>« {l.note} »</small>}
                  </td>
                  <td data-label="Le" className="dash-num">{seen(l.at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <section className="list-card dash-section" aria-labelledby="act-people">
        <div className="dash-section-head">
          <h2 id="act-people">Par architecte</h2>
        </div>
        {active.length ? (
          <table className="dash-table activity-table">
            <thead>
              <tr>
                <th>Architecte</th>
                <th>Dernière visite</th>
                <th>Visites</th>
                <th>Temps</th>
                <th>Parcours</th>
                <th>À regarder</th>
              </tr>
            </thead>
            <tbody>
              {active.map((r) => (
                <tr key={r.id}>
                  <td data-label="Architecte">
                    <Link to={`/app/activite/${r.id}`}>{r.name}</Link>
                    <small>{r.firm || r.email}</small>
                  </td>
                  <td data-label="Dernière visite">{seen(r.lastSeen)}</td>
                  <td data-label="Visites" className="dash-num">
                    {r.visits}
                  </td>
                  <td data-label="Temps" className="dash-num">
                    {r.time ? duration(r.time) : "—"}
                  </td>
                  <td data-label="Parcours">
                    <Steps steps={r.steps} reached={r.reached} />
                    <StepHalt halt={r.halt} />
                  </td>
                  <td data-label="À regarder">
                    <SignalBadges signals={r.signals} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="dash-empty">
            Aucun compte architecte pour l'instant. Les accès se créent dans
            « Accès ».
          </p>
        )}
        {retired.length > 0 && (
          <p className="dash-note activity-retired">
            Accès retirés :{" "}
            {retired.map((r, i) => (
              <span key={r.id}>
                {i > 0 && ", "}
                <Link to={`/app/activite/${r.id}`}>{r.name}</Link>
              </span>
            ))}
          </p>
        )}
      </section>
    </main>
  );
}
