import { useEffect, useState } from "react";
import {
  Link,
  useLoaderData,
  useSearchParams,
  type LoaderFunctionArgs,
  type ShouldRevalidateFunctionArgs,
} from "react-router";
import { TableHead } from "~/components/ui/table";
import { context, requireAdmin } from "../services/context.server";
import { activityOverview } from "../services/activity.server";
import { KEY_STEPS, WINDOW_DAYS, duration } from "../domain/activity";
import { JourneyBar, StepHalt, SignalBadges, seen } from "../components/activity/Activity";
import { pageTitle } from "../domain/brand";
import { adminJournal } from "../services/journal.server";
import { JOURNAL_DAYS, type JournalKind } from "../domain/journal";
import { FilterChips, type Chip } from "../components/lists/Filters";
import { Journal } from "../components/activity/Journal";
import { models3dUsage } from "../services/models3d-usage.server";
import { activityTrends } from "../services/admin-home.server";
import { KpiCard, KpiGrid, kpiDelta } from "~/components/ui/kpi-card";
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
  return { ...overview, journal: journal.entries, models3d, trends, now: new Date().toISOString() };
}

/** Filtrer le fil se fait à l'écran : ?qui et ?type ne relisent rien. */
export function shouldRevalidate(args: ShouldRevalidateFunctionArgs) {
  const { currentUrl, nextUrl, formMethod } = args;
  if (!formMethod && currentUrl.pathname === nextUrl.pathname) {
    const strip = (u: URL) => {
      const p = new URLSearchParams(u.search);
      p.delete("qui");
      p.delete("type");
      p.sort();
      return p.toString();
    };
    if (strip(currentUrl) === strip(nextUrl)) return false;
  }
  return args.defaultShouldRevalidate;
}

/**
 * Types du fil (relecture 3, défaut 22 ; W6 Vercel, Basecamp) : quatre
 * familles, une couleur de point chacune pour les deux qui comptent.
 */
const TYPES: { key: string; label: string; kinds: JournalKind[] }[] = [
  { key: "ventes", label: "Ventes", kinds: ["accepted", "direct", "signed", "invoiced", "paid", "order"] },
  { key: "client", label: "Réactions du client", kinds: ["viewed", "reviewed", "feedback"] },
  { key: "devis", label: "Devis et liens", kinds: ["quote", "link", "sent"] },
  { key: "acces", label: "Accès", kinds: ["account"] },
];
/** Le fil s'ouvre sur 10 événements, puis 10 de plus à chaque « Voir plus ». */
const PAGE = 10;

export default function Activity() {
  const { rows, funnel: steps, totals, journal, losses, models3d, trends, now } = useLoaderData<typeof loader>();
  const [params] = useSearchParams();
  const who = Number(params.get("qui")) || null;
  const type = TYPES.find((x) => x.key === params.get("type")) ?? null;
  const feed = journal.filter((e) => (!who || e.userId === who) && (!type || type.kinds.includes(e.kind)));
  const [limit, setLimit] = useState(PAGE);
  useEffect(() => setLimit(PAGE), [who, type?.key]);
  // « Par qui » : les architectes qui ont au moins un événement dans le fil.
  const inFeed = new Set(journal.map((e) => e.userId));
  const people = rows.filter((r) => inFeed.has(r.id));
  const chips: Chip[] = [
    {
      label: "Par qui",
      value: who ? (rows.find((r) => r.id === who)?.name ?? null) : null,
      params: ["qui"],
      searchLabel: "Rechercher un architecte",
      options: people.map((r) => ({
        value: String(r.id),
        label: r.name,
        hint: journal.filter((e) => e.userId === r.id).length,
      })),
    },
    {
      label: "Type",
      value: type?.label ?? null,
      params: ["type"],
      searchLabel: "Rechercher un type",
      options: TYPES.map((x) => ({
        value: x.key,
        label: x.label,
        hint: journal.filter((e) => x.kinds.includes(e.kind)).length,
      })),
    },
  ];
  const active = rows.filter((r) => r.active);
  const retired = rows.filter((r) => !r.active);
  const pcon = models3d.pconOpens > 0 || models3d.requests > 0;
  // Écart des chiffres : les mêmes jours juste avant (relecture 4, défaut 11).
  const compare = `vs ${WINDOW_DAYS} j préc.`;
  // Courbes sur la même période que la page (relecture 6, défaut 9).
  const span = `${WINDOW_DAYS} j`;
  return (
    <main id="contenu" className="workspace activity-page">
      <header className="list-header">
        <div>
          <h1>Activité</h1>
          <p>{WINDOW_DAYS} derniers jours</p>
        </div>
      </header>

      {/* Constat 19 : une courbe sous chaque chiffre, sur les 30 jours de la page.
          Constat 17 de la relecture : l'unité dans chaque libellé, même période. */}
      <KpiGrid className="activity-stats" label="Chiffres" rail>
        <KpiCard
          label="Architectes venus"
          value={`${totals.seen} / ${totals.accounts}`}
          zero={totals.seen === 0}
          trend={trends.seen}
          delta={kpiDelta(totals.seen, trends.previous.seen)}
          compare={compare}
          span={span}
        />
        <KpiCard
          label="Visites"
          value={totals.visits}
          zero={totals.visits === 0}
          trend={trends.visits}
          delta={kpiDelta(totals.visits, trends.previous.visits)}
          compare={compare}
          span={span}
        />
        {/* Sans suivi du temps sur la période, la carte se retire, comme sur
            téléphone (relecture 8, défaut 13). */}
        {(totals.time > 0 || trends.time.some((v) => v > 0)) && (
        <KpiCard
          label="Temps passé"
          value={totals.time ? duration(totals.time) : "0 min"}
          zero={!totals.time}
          trend={trends.time}
          delta={kpiDelta(totals.time, trends.previous.time, { percent: true, format: (ms) => duration(Math.max(ms, 60_000)) })}
          compare={compare}
          span={span}
        />
        )}
        <KpiCard
          label="Devis créés"
          value={totals.recentQuotes}
          zero={totals.recentQuotes === 0}
          trend={trends.quotes}
          delta={kpiDelta(totals.recentQuotes, trends.previous.quotes)}
          compare={compare}
          span={span}
        />
        {/* pCon : seulement s'il y a quelque chose à compter (constat 16). */}
        {pcon && (
          <KpiCard
            label="pCon et fichiers 3D"
            value={models3d.pconOpens}
            trend={trends.pcon}
            delta={kpiDelta(models3d.pconOpens, trends.previous.pcon)}
            compare={compare}
          span={span}
            foot={`${models3d.requests} demande${models3d.requests > 1 ? "s" : ""}`}
            title={models3d.pconByVendor.map((v) => `${v.vendor} (${v.opens})`).join(", ") || undefined}
          />
        )}
      </KpiGrid>

      <Tabs defaultValue="fil" className="mt-6 gap-4">
        <TabsList>
          <TabsTrigger value="fil" className="min-h-0 bg-transparent">Fil</TabsTrigger>
          <TabsTrigger value="parcours" className="min-h-0 bg-transparent">Parcours</TabsTrigger>
          <TabsTrigger value="architectes" className="min-h-0 bg-transparent">Par architecte</TabsTrigger>
        </TabsList>

        <TabsContent value="fil">
          <section className="list-card dash-section grid gap-4" aria-label="Fil d'activité">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <FilterChips chips={chips} />
              {/* Ce que dit la couleur du point. */}
              <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-xs text-muted-foreground" aria-label="Légende des points">
                <li className="flex items-center gap-1.5">
                  <span className="size-2 rounded-full bg-(--ok)" aria-hidden="true" />
                  Vente
                </li>
                <li className="flex items-center gap-1.5">
                  <span className="size-2 rounded-full bg-(--warn)" aria-hidden="true" />
                  Réaction du client
                </li>
                <li className="flex items-center gap-1.5">
                  <span className="size-2 rounded-full bg-(--line-strong)" aria-hidden="true" />
                  Devis, lien, accès
                </li>
              </ul>
            </div>
            <Journal
              entries={feed.slice(0, limit)}
              now={now}
              empty={who || type ? "Rien pour ce filtre." : `Rien ces ${JOURNAL_DAYS} derniers jours.`}
            />
            {feed.length > limit && (
              <Button type="button" variant="outline" size="sm" className="justify-self-start" onClick={() => setLimit((n) => n + PAGE)}>
                Voir plus
                <span className="text-muted-foreground tabular-nums">{feed.length - limit}</span>
              </Button>
            )}
          </section>
        </TabsContent>

        <TabsContent value="parcours" className="grid gap-4">
          <section className="list-card dash-section" aria-labelledby="act-funnel">
            <div className="dash-section-head">
              <h2 id="act-funnel">Parcours des architectes</h2>
              <p className="muted">Sur {totals.accounts} architectes</p>
            </div>
            <Funnel steps={steps.filter((s) => KEY_STEPS.includes(s.key))} total={totals.accounts} />
            <p className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
              <span className="admin-funnel-lost inline-block h-2.5 w-6 rounded-full" aria-hidden="true" />
              Perdus en route
            </p>
            <Collapsible>
              <CollapsibleTrigger asChild>
                <Button variant="ghost" size="sm" className="group mt-2 -ml-2.5">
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
        // Part perdue (Amplitude) : depuis l'étape précédente, ou, pour la
        // première, les comptes invités qui ne l'ont pas franchie.
        const drop = Math.max(0, (i > 0 ? steps[i - 1].count : total) - s.count);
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
              {/* Place réservée : « 1 / 5 » au même x, avec ou sans perte. */}
              <span className="admin-funnel-drop inline-block w-7 text-right">{drop > 0 ? `−${drop}` : ""}</span>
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
            <TableHead>Devis</TableHead>
            <TableHead>Architecte</TableHead>
            <TableHead>Motif</TableHead>
            <TableHead>Le</TableHead>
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
            <TableHead>Architecte</TableHead>
            {/* Relecture 8, défaut 14 : la date à 160 px, le nombre de
                visites à 24 px de la barre, la place à la barre. */}
            <TableHead className="w-40">Dernière visite</TableHead>
            <TableHead className="w-20 pr-6 text-right">Visites</TableHead>
            {showTime && <TableHead className="text-right">Temps</TableHead>}
            <TableHead>Parcours</TableHead>
            {showSignals && <TableHead>À regarder</TableHead>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-b align-top last:border-0">
              <td className="max-w-0 p-2" style={{ width: "28%" }}>
                <Link to={`/app/activite/${r.id}`} className="block break-words">
                  {r.name}
                </Link>
                <span className="block text-xs text-muted-foreground [overflow-wrap:anywhere]">
                  {r.firm || r.email}
                </span>
              </td>
              <td className="p-2 whitespace-nowrap">{seen(r.lastSeen)}</td>
              <td className="p-2 pr-6 text-right tabular-nums">{r.visits}</td>
              {showTime && <td className="p-2 text-right whitespace-nowrap tabular-nums">{r.time ? duration(r.time) : "—"}</td>}
              <td className="grid gap-1 p-2">
                <JourneyBar steps={r.steps} />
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
              <Link to={`/app/activite/${r.id}`} className="block break-words">
                {r.name}
              </Link>
              <span className="block text-xs text-muted-foreground [overflow-wrap:anywhere]">{r.firm || r.email}</span>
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
              <JourneyBar steps={r.steps} />
              <StepHalt halt={r.halt} />
            </div>
            <SignalBadges signals={r.signals} />
          </li>
        ))}
      </ul>
    </>
  );
}
