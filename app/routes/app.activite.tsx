import { Link, useLoaderData, type LoaderFunctionArgs } from "react-router";
import { context, requireAdmin } from "../services/context.server";
import { activityOverview } from "../services/activity.server";
import { KEY_STEPS, WINDOW_DAYS, duration } from "../domain/activity";
import { Steps, StepHalt, SignalBadges, seen } from "../components/activity/Activity";
import { pageTitle } from "../domain/brand";
import { adminJournal } from "../services/journal.server";
import { JOURNAL_DAYS } from "../domain/journal";
import { Journal } from "../components/activity/Journal";
import { models3dUsage } from "../services/models3d-usage.server";
import { activityTrends } from "../services/admin-home.server";
import { Sparkline } from "../components/Sparkline";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "~/components/ui/collapsible";
import { Button } from "~/components/ui/button";
import { ChevronDownIcon } from "lucide-react";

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
  const pcon = models3d.pconOpens > 0 || models3d.requests > 0;
  return (
    <main className="workspace activity-page">
      <header className="list-header">
        <div>
          <h1>Activité</h1>
          <p>{WINDOW_DAYS} derniers jours</p>
        </div>
      </header>

      {/* Constat 19 : une courbe sur 12 semaines sous chaque chiffre.
          Constat 17 de la relecture : l'unité dans chaque libellé, même période. */}
      <div className="dash-stats activity-stats admin-trend-stats">
        <div className="dash-stat">
          <span>Architectes venus</span>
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
          <strong>{totals.recentQuotes}</strong>
          <Sparkline values={trends.quotes} label="Par semaine, 12 semaines" />
        </div>
        {/* pCon : seulement s'il y a quelque chose à compter (constat 16). */}
        {pcon && (
          <div className="dash-stat" title={models3d.pconByVendor.map((v) => `${v.vendor} (${v.opens})`).join(", ") || undefined}>
            <span>pCon et fichiers 3D</span>
            <strong>
              {models3d.pconOpens}
              <em> · {models3d.requests} demande{models3d.requests > 1 ? "s" : ""}</em>
            </strong>
          </div>
        )}
      </div>

      <Tabs defaultValue="fil" className="mt-6 gap-4">
        <TabsList>
          <TabsTrigger value="fil" className="min-h-0 bg-transparent">Fil</TabsTrigger>
          <TabsTrigger value="parcours" className="min-h-0 bg-transparent">Parcours</TabsTrigger>
          <TabsTrigger value="architectes" className="min-h-0 bg-transparent">Par architecte</TabsTrigger>
        </TabsList>

        <TabsContent value="fil">
          <section className="list-card dash-section" aria-label="Fil d'activité">
            <Journal entries={journal} empty={`Rien ces ${JOURNAL_DAYS} derniers jours.`} />
          </section>
        </TabsContent>

        <TabsContent value="parcours" className="grid gap-4">
          <section className="list-card dash-section" aria-labelledby="act-funnel">
            <div className="dash-section-head">
              <h2 id="act-funnel">Parcours des architectes</h2>
              <p className="muted">Architectes ayant franchi chaque étape, sur {totals.accounts}</p>
            </div>
            <Funnel steps={steps.filter((s) => KEY_STEPS.includes(s.key))} total={totals.accounts} />
            <Collapsible>
              <CollapsibleTrigger asChild>
                <Button variant="ghost" size="sm" className="group mt-2 -ml-2">
                  Toutes les étapes ({steps.length})
                  <ChevronDownIcon className="transition-transform group-data-[state=open]:rotate-180" aria-hidden="true" />
                </Button>
              </CollapsibleTrigger>
              <CollapsibleContent className="pt-2">
                <Funnel steps={steps} total={totals.accounts} />
              </CollapsibleContent>
            </Collapsible>
          </section>

          {losses.all.total > 0 && <Losses losses={losses} />}
        </TabsContent>

        <TabsContent value="architectes">
          <section className="list-card dash-section" aria-label="Par architecte">
            {active.length ? <People rows={active} /> : (
              <p className="dash-empty">Aucun compte architecte pour l'instant.</p>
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
        </TabsContent>
      </Tabs>
    </main>
  );
}

type LoaderData = ReturnType<typeof useLoaderData<typeof loader>>;

/** Barres horizontales ; la part perdue depuis l'étape précédente est hachurée. */
function Funnel({ steps, total }: { steps: LoaderData["funnel"]; total: number }) {
  const pct = (n: number) => (total ? Math.round((n / total) * 100) : 0);
  return (
    <ol className="admin-funnel">
      {steps.map((s, i) => {
        const drop = i > 0 ? Math.max(0, steps[i - 1].count - s.count) : 0;
        return (
          <li key={s.key}>
            <span className="admin-funnel-label">{s.label}</span>
            <span className="admin-funnel-bar" aria-hidden="true">
              <span className="admin-funnel-kept" style={{ width: `${pct(s.count)}%` }} />
              {drop > 0 && <span className="admin-funnel-lost" style={{ width: `${pct(drop)}%` }} />}
            </span>
            <span className="admin-funnel-count">
              {s.count}
              <span className="muted"> / {total}</span>
              {drop > 0 && <span className="admin-funnel-drop"> −{drop}</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function Losses({ losses }: { losses: LoaderData["losses"] }) {
  return (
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
            <span className="activity-funnel-drop">{r.count ? `${Math.round(r.share * 100)} %` : ""}</span>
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
  );
}

/**
 * Par architecte (constats 74 et 75) : colonnes vides masquées, pastilles
 * avec infobulle, « Prochaine étape : … » ; sur mobile, des cartes en grille
 * fixe de deux colonnes.
 */
function People({ rows }: { rows: LoaderData["rows"] }) {
  const showTime = rows.some((r) => r.time > 0);
  const showSignals = rows.some((r) => r.signals.length > 0);
  return (
    <>
      <table className="hidden w-full text-sm sm:table" data-slot="table">
        <thead>
          <tr className="border-b text-left text-muted-foreground">
            <th className="h-10 px-2 font-medium">Architecte</th>
            <th className="h-10 px-2 font-medium">Dernière visite</th>
            <th className="h-10 px-2 text-right font-medium">Visites</th>
            {showTime && <th className="h-10 px-2 text-right font-medium">Temps</th>}
            <th className="h-10 px-2 font-medium">Parcours</th>
            {showSignals && <th className="h-10 px-2 font-medium">À regarder</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-b align-top last:border-0">
              <td className="max-w-0 p-2" style={{ width: "28%" }}>
                <Link to={`/app/activite/${r.id}`} className="block truncate font-medium" title={r.name}>
                  {r.name}
                </Link>
                <span className="block truncate text-xs text-muted-foreground" title={r.firm || r.email}>
                  {r.firm || r.email}
                </span>
              </td>
              <td className="p-2 whitespace-nowrap">{seen(r.lastSeen)}</td>
              <td className="p-2 text-right tabular-nums">{r.visits}</td>
              {showTime && <td className="p-2 text-right whitespace-nowrap tabular-nums">{r.time ? duration(r.time) : "—"}</td>}
              <td className="grid gap-1 p-2">
                <Steps steps={r.steps} reached={r.reached} />
                <StepHalt halt={r.halt} />
              </td>
              {showSignals && (
                <td className="p-2">
                  <SignalBadges signals={r.signals} />
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="m-0 grid list-none gap-3 p-0 sm:hidden">
        {rows.map((r) => (
          <li key={r.id} className="grid gap-3 rounded-lg border border-border p-3">
            <div className="min-w-0">
              <Link to={`/app/activite/${r.id}`} className="block truncate font-medium" title={r.name}>
                {r.name}
              </Link>
              <span className="block truncate text-xs text-muted-foreground">{r.firm || r.email}</span>
            </div>
            <dl className="m-0 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
              <div className="min-w-0">
                <dt className="text-xs text-muted-foreground">Dernière visite</dt>
                <dd className="m-0">{seen(r.lastSeen)}</dd>
              </div>
              <div className="min-w-0">
                <dt className="text-xs text-muted-foreground">Visites</dt>
                <dd className="m-0 tabular-nums">
                  {r.visits}
                  {r.time > 0 && <span className="text-muted-foreground"> · {duration(r.time)}</span>}
                </dd>
              </div>
            </dl>
            <div className="grid gap-1">
              <Steps steps={r.steps} reached={r.reached} />
              <StepHalt halt={r.halt} />
            </div>
            <SignalBadges signals={r.signals} />
          </li>
        ))}
      </ul>
    </>
  );
}
