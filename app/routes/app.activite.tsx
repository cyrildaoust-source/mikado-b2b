import { Fragment } from "react";
import { initials } from "../domain/account";
import { BrandLink } from "../components/catalog/BrandLink";
import { Disclosure } from "../components/Disclosure";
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
import { numberedPage } from "../lib/pagination";
import { useListPreview } from "../components/VoirPlus";
import { PageLinks } from "../components/ui/PageLinks";

export const meta = () => [{ title: pageTitle("Activité") }];

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  requireAdmin(c);
  const url = new URL(request.url);
  const [overview, journal, models3d] = await Promise.all([
    activityOverview(c.shop),
    // Une seule page de la période est envoyée au navigateur.
    adminJournal(c.shop, { limit: Infinity }),
    models3dUsage(c.shop, WINDOW_DAYS),
  ]);
  const { rows, ...rest } = overview;
  const active = rows
    .filter((r) => r.active)
    .sort((a, b) => Number(b.house) - Number(a.house) || (b.lastSeen?.getTime() ?? 0) - (a.lastSeen?.getTime() ?? 0))
    .map(({ id, name, firm, email, house, signals, latestProject, lastSeen, visits, time }) => ({
      id, name, office: house || !firm ? email : firm, house, signals, latestProject, lastSeen, visits, time,
    }));
  return {
    ...rest,
    journal: numberedPage(url, "journal", journal.entries),
    active: numberedPage(url, "architectes", active),
    showJournal: url.searchParams.has("journal"),
    showPeople: url.searchParams.has("architectes"),
    retired: rows.filter((r) => !r.active).map((r) => ({ id: r.id, name: r.name })),
    models3d,
  };
}

export default function Activity() {
  const { active: people, showJournal, showPeople, retired, funnel: steps, totals, journal, losses, models3d } =
    useLoaderData<typeof loader>();

  const preview = useListPreview(people.items, 4, people.total, showPeople);
  const active = preview.items;

  return (
    <main className="workspace activity-page">
      <header className="list-header">
        <div>
          <h1>Activité</h1>
          <p>Visites sur {WINDOW_DAYS} jours, hors comptes administrateurs.</p>
        </div>
      </header>

      <div className="dash-stats activity-stats">
        <div className="dash-stat">
          <span>Comptes actifs</span>
          <strong>
            {totals.seen}
            <em> / {totals.accounts}</em>
          </strong>
          <div className="activity-funnel-track" aria-hidden="true">
            <span style={{ width: `${totals.accounts ? totals.seen / totals.accounts * 100 : 0}%` }} />
          </div>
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
          <Link to="/app/utilisateurs">Gérer les accès</Link>
        </div>
        {active.length ? (
          <ul className="record-list activity-people" id="architectes" tabIndex={-1}>
            {active.map((r) => (
              <li key={r.id}>
                <div className="person-identity">
                  <span className="person-mark" aria-hidden="true">{initials(r.name)}</span>
                  <div>
                    <Link className="person-link" to={`/app/activite/${r.id}`}>{r.name}</Link>
                    <small>
                      {r.house && <strong>Boutique · </strong>}
                      {r.office.split(/(?=@)|(?<=[._+-])/).map((part, i) => (
                        <Fragment key={i}>{i > 0 && <wbr />}{part}</Fragment>
                      ))}
                    </small>
                    <SignalBadges signals={r.signals} />
                  </div>
                </div>
                <div>
                  {r.latestProject ? (
                    <>
                      <Link to={`/app/quotes/${r.latestProject.id}`}>{r.latestProject.title}</Link>
                      <small>{seen(r.latestProject.updatedAt)}</small>
                    </>
                  ) : "—"}
                </div>
                <div>
                  <span className="record-caption">Dernière visite</span>{seen(r.lastSeen)}
                  <small>{r.visits} visite{r.visits > 1 ? "s" : ""}</small>
                </div>
                <div className="dash-num">
                  <span className="record-caption">{WINDOW_DAYS} j</span>{r.time ? duration(r.time) : "—"}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="dash-empty">Aucun compte architecte pour l'instant.</p>
        )}
        {preview.short || people.count === 1 ? preview.toggle : <PageLinks page={people} target="architectes" label="Par architecte" />}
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

      <Disclosure className="overview-panel" id="act-journal" key={String(showJournal)} title="Fil d'activité" aside={journal.total} defaultOpen={showJournal} tabIndex={-1}>
          <p className="muted">Tous les comptes · {JOURNAL_DAYS} derniers jours</p>
        <Journal
          entries={journal.items}
          empty={`Rien ces ${JOURNAL_DAYS} derniers jours.`}
        />
        <PageLinks page={journal} target="act-journal" label="Fil d’activité" />
      </Disclosure>

      <Disclosure className="overview-panel" id="act-funnel" title="Parcours des architectes">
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
      </Disclosure>

      <Disclosure className="overview-panel" id="act-models" title="Modèles 3D" aside={models3d.requests + models3d.pconOpens}>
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
            {models3d.pconByVendor.map((v, i) => (
              <span key={v.vendor}>{i > 0 && " · "}<BrandLink vendor={v.vendor} /> ({v.opens})</span>
            ))}
          </p>
        )}
      </Disclosure>

      <Disclosure className="overview-panel" id="act-losses" title="Devis perdus par motif" aside={losses.all.total}>
          <p className="muted">
            {losses.all.total} au total, dont {losses.recent.total} sur {WINDOW_DAYS} jours.
            Les devis rangés sans motif de perte sont exclus.
          </p>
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
            <ul className="record-list lost-projects">
              {losses.latest.map((l) => (
                <li key={l.id}>
                  <div>
                    <Link to={`/app/quotes/${l.id}`}>{l.number || l.title}</Link>
                    {l.number && <small>{l.title}</small>}
                  </div>
                  <div>{l.ownerId ? <Link to={`/app/activite/${l.ownerId}`}>{l.owner}</Link> : l.owner}</div>
                  <div>
                    {l.reason}
                    {l.note && <small>« {l.note} »</small>}
                  </div>
                  <div className="dash-num">{seen(l.at)}</div>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="dash-empty">
            Aucun devis perdu déclaré pour l'instant.
          </p>
        )}
      </Disclosure>
    </main>
  );
}
