import { Count } from "~/components/ui/count";
import { Link, useLocation } from "react-router";
import { NavTabs } from "~/components/ui/nav-tabs";
import { DEFAULT_KPI_PERIOD } from "../../domain/trend";
import { ExternalLinkIcon } from "lucide-react";
import { screenIntl } from "../../i18n/core";
import { tidy } from "../../domain/typography";
import { money } from "../../domain/format";
import { cn } from "~/lib/utils";
import { KpiCard, KpiGrid, type KpiDelta } from "~/components/ui/kpi-card";
import type {
  AdminKpis,
  AdminTodo,
  AdminTodoKind,
  Kpi,
} from "../../services/admin-home.server";

// Accueil de l'équipe (audit du 14/12/2026, constat 3, option A) : quatre
// chiffres avec leur courbe, puis une seule file « À faire ». Le reste vit
// dans les pages du menu.
//
// Relecture du 15/12/2026 (défauts 8, 32 à 35 ; Mobbin W1 Whop, Amplitude,
// Mixpanel) : période et comparaison visibles, écart en pastille, carte à 0
// atténuée, grille 2 × 2 sur mobile ; file groupée par client, une ligne par
// tâche ; les bons à recevoir deviennent une ligne de la file.

const VERB: Record<AdminTodoKind | "receive", string> = {
  check: "Vérifier",
  late: "Relancer",
  invoice: "Facturer",
  order: "Commander",
  issue: "Répondre",
  deliver: "Livrer",
  access: "Accès",
  samples: "Échantillons",
  visit: "Visite",
  receive: "Réceptionner",
};
const TONE: Partial<Record<AdminTodoKind, string>> = {
  // Retard : orange partout ; le rouge est réservé au destructif (défaut 20).
  check: "text-(--warn)",
  late: "text-(--warn)",
  issue: "text-(--warn)",
};

/** Sens souhaité d'un chiffre : la pastille est verte quand il va dans ce sens. */
type Better = "up" | "down" | "none";

const compact = (cents: number) =>
  new Intl.NumberFormat(screenIntl(), {
    style: "currency",
    currency: "EUR",
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(cents / 100);

/** Écart d'un chiffre avec la période de comparaison, pour KpiCard. */
function kpiDelta(kpi: Kpi, isMoney: boolean, better: Better): KpiDelta | null {
  const diff = kpi.value - kpi.previous;
  // Deux zéros : « stable » quand même, pour que les quatre cartes aient la
  // même ligne d'écart (relecture 3, défaut 21).
  const sign = diff > 0 ? "+" : diff < 0 ? "−" : "";
  const text =
    diff === 0
      ? "stable"
      : isMoney && kpi.previous > 0
        ? `${sign}${Math.abs(Math.round((diff / kpi.previous) * 100))} %`
        : isMoney
          ? `${sign}${compact(Math.abs(diff))}`
          : `${sign}${Math.abs(diff)}`;
  const good = diff !== 0 && better !== "none" && (diff > 0) === (better === "up");
  const bad = diff !== 0 && better !== "none" && !good;
  return { text, tone: good ? "good" : bad ? "bad" : "neutral" };
}

/** Un chiffre de l'accueil : la carte commune KpiCard. */
function HomeKpi({
  label,
  kpi,
  to,
  isMoney = false,
  better = "none",
  alert = false,
}: {
  label: string;
  kpi: Kpi;
  to: string;
  isMoney?: boolean;
  better?: Better;
  alert?: boolean;
}) {
  const zero = kpi.value === 0;
  return (
    <KpiCard
      label={label}
      value={isMoney ? money(kpi.value) : kpi.value}
      delta={kpiDelta(kpi, isMoney, better)}
      trend={kpi.trend}
      zero={zero}
      alert={alert && !zero}
      to={to}
      compare={`vs ${kpi.days} j préc.`}
      span={`${kpi.days} j`}
    />
  );
}

/** Sélecteur de période des chiffres (Mixpanel W1) : 7, 30 ou 90 jours, dans l'adresse. */
function PeriodTabs({ days }: { days: number }) {
  const { search } = useLocation();
  const to = (n: number) => {
    const p = new URLSearchParams(search);
    if (n === DEFAULT_KPI_PERIOD) p.delete("periode");
    else p.set("periode", String(n));
    const q = p.toString();
    return q ? `?${q}` : ".";
  };
  return (
    <NavTabs
      label="Période des chiffres"
      items={([7, 30, 90] as const).map((n) => ({ to: to(n), label: `${n} j`, active: n === days }))}
    />
  );
}

type Row = Pick<AdminTodo, "key" | "href" | "title" | "group" | "groupMeta" | "detail"> & {
  kind: AdminTodoKind | "receive";
  external?: boolean;
};

/** Groupes dans l'ordre de leur tâche la plus urgente. */
function groupRows(rows: Row[]) {
  const groups = new Map<string, { name: string; meta?: string | null; rows: Row[] }>();
  for (const r of rows) {
    const k = `${r.group}\u0000${r.groupMeta ?? ""}`;
    if (!groups.has(k)) groups.set(k, { name: r.group, meta: r.groupMeta, rows: [] });
    groups.get(k)!.rows.push(r);
  }
  return [...groups.entries()].map(([key, g]) => ({ key, ...g }));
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
  const rows: Row[] = [
    ...todos,
    ...(receive && receive.count > 0
      ? [
          {
            key: "receive",
            kind: "receive" as const,
            href: receiveUrl,
            external: true,
            title:
              (receive.count > 1 ? `${receive.count} bons de commande` : "1 bon de commande") +
              (receive.missingTransfer > 0 ? ` · ${receive.missingTransfer} sans transfert` : ""),
            group: "Fournisseurs",
          },
        ]
      : []),
  ];
  const groups = groupRows(rows);
  return (
    <main id="contenu" className="workspace dashboard admin-home">
      {/* Sélecteur de période sur la ligne du titre (relecture 3, défaut 21). */}
      <header className="admin-home-head flex-nowrap items-start justify-between gap-4 max-[479px]:flex-wrap">
        <div className="min-w-0">
          <h1>Accueil</h1>
          <p className="dash-date">{today}</p>
        </div>
        <div className="flex-none">
          <PeriodTabs days={kpis.invoiced.days} />
        </div>
      </header>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <nav className="mb-8" aria-label="Chiffres">
        <KpiGrid className="lg:grid-cols-4" rail="etroit">
        <HomeKpi
          label="Facturé HTVA"
          kpi={kpis.invoiced}
          to="/app/a-facturer"
          isMoney
          better="up"
        />
        <HomeKpi label="À facturer HTVA" kpi={kpis.toInvoice} to="/app/a-facturer" isMoney />
        <HomeKpi
          label="Contresignatures en retard"
          kpi={kpis.lateSignatures}
          to="/app/devis?status=late"
          better="down"
          alert
        />
        <HomeKpi
          label="Envoyés sans réponse"
          kpi={kpis.unanswered}
          to="/app/devis?status=sent"
          better="down"
        />
        </KpiGrid>
      </nav>

      <section aria-labelledby="admin-todo">
        <h2 id="admin-todo" className="mb-2 flex items-baseline gap-2">
          À faire
          {rows.length > 0 && <Count>{rows.length}</Count>}
        </h2>
        {groups.length ? (
          <div className="divide-y divide-border border-y border-border">
            {groups.map((g) => (
              <section key={g.key} className="py-2" aria-label={g.name}>
                {/* Nom entier ; sur mobile, l'architecte passe sur sa propre ligne (défaut 11). */}
                <h3
                  className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 px-2 py-1 text-sm font-medium"
                  title={[g.name, g.meta].filter(Boolean).join(" · ")}
                >
                  <span className="min-w-0 break-words">{g.name}</span>
                  {g.meta && (
                    <>
                      <span aria-hidden="true" className="font-normal text-muted-foreground max-[479px]:hidden">·</span>
                      <span className="min-w-0 font-normal break-words text-muted-foreground max-[479px]:basis-full">{g.meta}</span>
                    </>
                  )}
                </h3>
                <ul className="m-0 grid grid-cols-1 list-none p-0">
                  {g.rows.map((x) => {
                    const inner = (
                      <>
                        <span
                          className={cn(
                            "w-24 flex-none text-xs font-semibold text-muted-foreground max-[479px]:w-20 max-[359px]:w-full",
                            x.kind !== "receive" && TONE[x.kind],
                          )}
                        >
                          {VERB[x.kind]}
                        </span>
                        {/* Titre entier, à la ligne au besoin (Cyril, 10/12/2026). */}
                        <span className="grid min-w-0 flex-1">
                          <span className="break-words">
                            {tidy(x.title)}
                          </span>
                          {/* Téléphone : la date ou l'avancement sous le titre, qui garde sa largeur. */}
                          {x.detail && (
                            <span className="text-xs text-muted-foreground tabular-nums min-[480px]:hidden">{x.detail}</span>
                          )}
                        </span>
                        {x.detail && (
                          <span className="flex-none text-xs text-muted-foreground tabular-nums max-[479px]:hidden">{x.detail}</span>
                        )}
                        {x.external && <ExternalLinkIcon aria-hidden="true" className="size-3.5 flex-none self-start mt-0.5 text-muted-foreground" />}
                      </>
                    );
                    // Verbe sur la ligne de base de la première ligne du titre,
                    // même sur trois lignes (relecture 5, défaut 10).
                    // Sous 360 px, le verbe passe au-dessus et le titre prend
                    // toute la largeur (relecture 7, défaut 19).
                    const cls =
                      "flex min-h-11 min-w-0 items-baseline gap-3 max-[359px]:flex-wrap max-[359px]:gap-y-0.5 rounded-md px-2 py-3 text-sm text-foreground no-underline hover:bg-muted/50 focus-visible:ring-[3px] focus-visible:ring-ring/60 focus-visible:outline-none";
                    return (
                      <li key={x.key} className="min-w-0">
                        {x.external ? (
                          <a className={cls} href={x.href} target="_blank" rel="noreferrer">
                            {inner}
                            <span className="sr-only">(Shopify, nouvel onglet)</span>
                          </a>
                        ) : (
                          <Link to={x.href} className={cls}>
                            {inner}
                          </Link>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        ) : (
          <p className="dash-empty">Rien à faire.</p>
        )}
      </section>
    </main>
  );
}
