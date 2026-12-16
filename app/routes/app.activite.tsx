import { Link, useLoaderData, type LoaderFunctionArgs } from "react-router";
import { context, requireAdmin } from "../services/context.server";
import { activityOverview } from "../services/activity.server";
import { WINDOW_DAYS, duration } from "../domain/activity";
import { SignalBadges, seen } from "../components/activity/Activity";
import { pageTitle } from "../domain/brand";
import { adminJournal } from "../services/journal.server";
import { JOURNAL_DAYS } from "../domain/journal";
import { Journal } from "../components/activity/Journal";
import { models3dUsage } from "../services/models3d-usage.server";
import { voirPlus } from "../lib/voir-plus";
import { VoirPlus } from "../components/VoirPlus";

export const meta = () => [{ title: pageTitle("Activité") }];

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  requireAdmin(c);
  const url = new URL(request.url);
  const [overview, journal, models3d] = await Promise.all([
    activityOverview(c.shop),
    // Tout le fil de la période est calculé en mémoire ; l'écran n'en reçoit
    // qu'une tranche, « Voir plus » donne la suivante (14/12/2026).
    adminJournal(c.shop, { limit: Infinity }),
    models3dUsage(c.shop, WINDOW_DAYS),
  ]);
  const { rows, ...rest } = overview;
  const active = rows
    .filter((r) => r.active)
    .sort((a, b) => (b.lastSeen?.getTime() ?? 0) - (a.lastSeen?.getTime() ?? 0))
    .map(({ id, name, firm, email, signals, latestProject, lastSeen, visits, time }) => ({
      id, name, office: firm || email, signals, latestProject, lastSeen, visits, time,
    }));
  return {
    ...rest,
    journal: voirPlus(url, "journal").cut(journal.entries, journal.entries.length),
    active: voirPlus(url, "architectes").cut(active, active.length),
    retired: rows.filter((r) => !r.active).map((r) => ({ id: r.id, name: r.name })),
    models3d,
  };
}

export default function Activity() {
  const { active: people, retired, funnel: steps, totals, journal, losses, models3d } =
    useLoaderData<typeof loader>();
  const active = people.items;
  return (
    <main className="workspace activity-page">
      <header className="list-header">
        <div>
          <h1>Activité</h1>
          <p>Temps estimé d’après les visites des {WINDOW_DAYS} derniers jours.</p>
        </div>
      </header>

      <div className="dash-stats activity-stats">
        <div className="dash-stat">
          <span>Architectes actifs</span>
          <strong>
            {totals.seen}
            <em> / {totals.accounts}</em>
          </strong>
        </div>
        <div className="dash-stat">
          <span>Visites</span>
          <strong>{totals.visits}</strong>
          {totals.visits > 0 && <small>{duration(totals.time / totals.visits)} en moyenne</small>}
        </div>
        <div className="dash-stat">
          <span>Temps estimé</span>
          <strong>{totals.time ? duration(totals.time) : "0 min"}</strong>
        </div>
        <div className="dash-stat">
          <span>Devis depuis l’ouverture</span>
          <strong>{totals.quotes}</strong>
        </div>
      </div>

      <section className="dash-section" aria-labelledby="act-people">
        <div className="dash-section-head">
          <h2 id="act-people">Par architecte</h2>
        </div>
        {active.length ? (
          <table className="dash-table activity-table">
            <thead>
              <tr>
                <th>Architecte</th>
                <th>Dernier projet modifié</th>
                <th>Dernière visite</th>
                <th>Temps total · {WINDOW_DAYS} j</th>
              </tr>
            </thead>
            <tbody>
              {active.map((r) => (
                <tr key={r.id}>
                  <td data-label="Architecte">
                    <Link to={`/app/activite/${r.id}`}>{r.name}</Link>
                    <small>{r.office}</small>
                    <SignalBadges signals={r.signals} />
                  </td>
                  <td data-label="Dernier projet modifié">
                    {r.latestProject ? (
                      <>
                        <Link to={`/app/quotes/${r.latestProject.id}`}>{r.latestProject.title}</Link>
                        <small>{seen(r.latestProject.updatedAt)}</small>
                      </>
                    ) : "—"}
                  </td>
                  <td data-label="Dernière visite">
                    {seen(r.lastSeen)}
                    <small>{r.visits} visite{r.visits > 1 ? "s" : ""}</small>
                  </td>
                  <td data-label={`Temps total · ${WINDOW_DAYS} j`} className="dash-num">
                    {r.time ? duration(r.time) : "—"}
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
        <VoirPlus page={people} />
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

      <section className="dash-section" aria-labelledby="act-journal">
        <div className="dash-section-head">
          <h2 id="act-journal">Fil d'activité</h2>
          <p className="muted">Tous les comptes · {JOURNAL_DAYS} derniers jours</p>
        </div>
        <Journal
          entries={journal.items}
          empty={`Rien ces ${JOURNAL_DAYS} derniers jours.`}
        />
        <VoirPlus page={journal} />
      </section>

      <section className="dash-section" aria-labelledby="act-funnel">
        <div className="dash-section-head">
          <h2 id="act-funnel">Parcours des architectes</h2>
        </div>
        <ol className="activity-funnel">
          {steps.map((s, i) => {
            const share = totals.accounts ? s.count / totals.accounts : 0;
            const drop = i > 0 ? steps[i - 1].count - s.count : 0;
            return (
              <li key={s.key}>
                <span className="activity-funnel-label">{s.label}</span>
                <span className="activity-funnel-track" aria-hidden="true">
                  <span style={{ width: `${Math.round(share * 100)}%` }} />
                </span>
                <span className="activity-funnel-count">
                  {s.count}
                  <span className="muted"> / {totals.accounts}</span>
                </span>
                <span className="activity-funnel-drop">
                  {drop > 0 ? `${drop} s'arrête${drop > 1 ? "nt" : ""} ici` : ""}
                </span>
              </li>
            );
          })}
        </ol>
      </section>

      <section className="dash-section" aria-labelledby="act-models">
        <div className="dash-section-head">
          <h2 id="act-models">Modèles 3D</h2>
        </div>
        <div className="dash-stats activity-stats">
          <div className="dash-stat">
            <span>Ouvertures pCon</span>
            <strong>{models3d.pconOpens}</strong>
            <small>
              par {models3d.pconArchitects} architecte
              {models3d.pconArchitects > 1 ? "s" : ""}
            </small>
          </div>
          <div className="dash-stat">
            <span>Demandes de fichiers</span>
            <strong>{models3d.requests}</strong>
            <small>envoyées à la boutique</small>
          </div>
        </div>
        {models3d.pconByVendor.length > 0 && (
          <p className="dash-note">
            Par marque :{" "}
            {models3d.pconByVendor.map((v) => `${v.vendor} (${v.opens})`).join(", ")}
          </p>
        )}
      </section>

      <section className="dash-section" aria-labelledby="act-losses">
        <div className="dash-section-head">
          <h2 id="act-losses">Devis perdus par motif</h2>
          <p className="muted">
            {losses.all.total} au total, dont {losses.recent.total} sur {WINDOW_DAYS} jours.
            Les devis rangés sans motif de perte sont exclus.
          </p>
        </div>
        {losses.all.total ? (
          <>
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
          </>
        ) : (
          <p className="dash-empty">
            Aucun devis perdu déclaré pour l'instant.
          </p>
        )}
      </section>
    </main>
  );
}
