import { Count } from "~/components/ui/count";
import { Link } from "react-router";
import { ExternalLinkIcon } from "lucide-react";
import { screenIntl } from "../../i18n/core";
import { tidy } from "../../domain/typography";
import { money } from "../../domain/format";
import { cn } from "~/lib/utils";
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

function Delta({ kpi, isMoney, better }: { kpi: Kpi; isMoney: boolean; better: Better }) {
  const diff = kpi.value - kpi.previous;
  if (kpi.value === 0 && kpi.previous === 0) return null;
  const at = new Date(kpi.compare.at);
  const since =
    kpi.compare.kind === "month"
      ? at.toLocaleDateString(screenIntl(), { month: "short", timeZone: "Europe/Brussels" })
      : at.toLocaleDateString(screenIntl(), { day: "numeric", month: "short", timeZone: "Europe/Brussels" });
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
  return (
    <span
      className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5"
      title={
        kpi.compare.kind === "month"
          ? `Comparé à la même période de ${since}`
          : `Comparé au ${since}`
      }
    >
      <span
        className={cn(
          "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap tabular-nums",
          good ? "bg-(--ok-bg) text-(--ok)" : bad ? "bg-(--danger-soft) text-destructive" : "bg-muted text-muted-foreground",
        )}
      >
        {text}
      </span>
      <span className="text-xs whitespace-nowrap text-muted-foreground">vs {since}</span>
    </span>
  );
}

function KpiCard({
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
  const warn = alert && !zero;
  return (
    <Link
      to={to}
      className={cn(
        "admin-kpi flex min-w-0 flex-col gap-1.5 rounded-xl border border-border bg-card p-3 text-foreground no-underline transition-colors hover:bg-muted/50 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none min-[480px]:p-4",
        warn && "admin-kpi-alert border-(--warn) bg-(--warn-bg) hover:bg-(--warn-bg)",
        zero && "border-dashed bg-transparent",
      )}
    >
      <span className="truncate text-xs text-muted-foreground min-[480px]:text-sm" title={label}>
        {label}
      </span>
      <strong
        className={cn(
          "text-lg leading-tight font-semibold tabular-nums min-[480px]:text-2xl",
          warn && "text-(--warn)",
          zero && "font-normal text-muted-foreground",
        )}
      >
        {isMoney ? money(kpi.value) : kpi.value}
      </strong>
      <Delta kpi={kpi} isMoney={isMoney} better={better} />
      {!zero && (
        <span className="mt-auto grid gap-0.5 pt-1 max-[479px]:hidden">
          <Sparkline values={kpi.trend} label="12 dernières semaines" />
          <span className="flex justify-between text-xs text-muted-foreground">
            <span>12 sem.</span>
            <span>auj.</span>
          </span>
        </span>
      )}
    </Link>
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
      <nav className="mb-8 grid grid-cols-2 gap-2 min-[480px]:gap-3 lg:grid-cols-4" aria-label="Chiffres">
        <KpiCard
          label="Facturé ce mois (HTVA)"
          kpi={kpis.invoiced}
          to="/app/a-facturer"
          isMoney
          better="up"
        />
        <KpiCard label="À facturer" kpi={kpis.toInvoice} to="/app/a-facturer" isMoney />
        <KpiCard
          label="Contresignatures en retard"
          kpi={kpis.lateSignatures}
          to="/app/devis?status=late"
          better="down"
          alert
        />
        <KpiCard
          label="Envoyés sans réponse"
          kpi={kpis.unanswered}
          to="/app/devis?status=sent"
          better="down"
        />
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
                <h3
                  className="flex min-w-0 items-baseline gap-1.5 px-2 py-1 text-sm font-medium"
                  title={[g.name, g.meta].filter(Boolean).join(" · ")}
                >
                  <span className="min-w-0 shrink truncate">{g.name}</span>
                  {g.meta && (
                    <span className="min-w-0 flex-1 truncate font-normal text-muted-foreground">· {g.meta}</span>
                  )}
                </h3>
                <ul className="m-0 grid grid-cols-1 list-none p-0">
                  {g.rows.map((x) => {
                    const inner = (
                      <>
                        <span
                          className={cn(
                            "w-24 flex-none text-xs font-semibold text-muted-foreground max-[479px]:w-20",
                            x.kind !== "receive" && TONE[x.kind],
                          )}
                        >
                          {VERB[x.kind]}
                        </span>
                        <span className="min-w-0 flex-1 truncate" title={tidy(x.title)}>
                          {tidy(x.title)}
                        </span>
                        {x.detail && (
                          <span className="flex-none text-xs text-muted-foreground tabular-nums">{x.detail}</span>
                        )}
                        {x.external && <ExternalLinkIcon aria-hidden="true" className="size-3.5 flex-none text-muted-foreground" />}
                      </>
                    );
                    const cls =
                      "flex min-h-11 min-w-0 items-center gap-3 rounded-md px-2 text-sm text-foreground no-underline hover:bg-muted/50 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none";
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
