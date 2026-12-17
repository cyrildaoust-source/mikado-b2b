import { ChevronRight, LoaderCircle } from "lucide-react";
import { Link, useNavigation, useSearchParams } from "react-router";
import type {
  AdminKpis,
  AdminRow,
  Kpi,
} from "../../services/admin-home.server";
import type { SupplierBlock } from "../../domain/supplier-orders";
import { useT } from "../../i18n/react";
import { sparkPoints } from "../../domain/trend";
import type { Tranche } from "../../lib/voir-plus";
import { SupplierOrdersSection } from "./SupplierOrders";
import { VoirPlus } from "../VoirPlus";
import { Disclosure } from "../Disclosure";
import { ToggleGroup, ToggleGroupItem } from "../ui/toggle-group";

const actions = {
  check: "Vérifier",
  late: "Relancer",
  invoice: "Facturer",
  order: "Commander",
  issue: "Résoudre",
  reply: "Répondre",
  deliver: "Livrer",
  access: "Valider",
  samples: "Préparer",
  visit: "Confirmer",
};

function Indicator({
  label,
  data,
  to,
  currency = false,
  periodTotal = false,
  alert = false,
}: {
  label: string;
  data: Kpi;
  to: string;
  currency?: boolean;
  periodTotal?: boolean;
  alert?: boolean;
}) {
  const { t, money } = useT();

  const points = sparkPoints(data.trend, 240, 24)
    .map(({ x, y }) => `${x},${y}`)
    .join(" ");

  const format = (n: number) => (currency ? money(n) : String(n));

  const comparison = periodTotal
    ? t("Période précédente")
    : t("Il y a {n} jours", { n: data.days });

  return (
    <Link
      to={to}
      className="daily-indicator min-w-0 gap-1 rounded-lg border border-border p-3 wrap-anywhere hover:bg-muted sm:p-4"
    >
      <span className="text-sm">{label}</span>
      <span className="text-base font-medium tabular-nums sm:text-2xl">
        {format(data.value)}
      </span>
      <span className="text-xs text-muted-foreground tabular-nums">
        {comparison} ·{" "}
        <span className="inline-block max-w-full">{format(data.previous)}</span>
      </span>
      {data.trend.some(Boolean) && (
        <svg
          viewBox="0 0 240 24"
          preserveAspectRatio="none"
          aria-hidden="true"
          className={`mt-2 h-5 w-full sm:h-6 ${alert && data.value ? "text-(--warn)" : "text-primary"}`}
        >
          <polygon
            points={`0,24 ${points} 240,24`}
            fill="currentColor"
            fillOpacity="0.08"
          />
          <polyline
            points={points}
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      )}
    </Link>
  );
}

export function AdminStatistics({ kpis }: { kpis: AdminKpis }) {
  const { t } = useT();
  const [, setSearch] = useSearchParams();
  const days = kpis.invoiced.days;
  const { location, state } = useNavigation();

  const next =
    location?.pathname === "/app/admin"
      ? new URLSearchParams(location.search).get("jours")
      : null;

  const refreshing = state === "loading" && !!next && next !== String(days);

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2 sm:mb-6 sm:gap-3">
        <h2>{t("Période")}</h2>
        <div className="ml-auto flex items-center gap-2">
          {refreshing && (
            <span role="status">
              <LoaderCircle aria-hidden className="size-4 animate-spin" />
              <span className="sr-only">{t("Actualisation…")}</span>
            </span>
          )}
          <ToggleGroup
            spacing={1}
            type="single"
            size="sm"
            aria-label={t("Période")}
            value={next || String(days)}
            onValueChange={(jours) => {
              if (jours)
                setSearch(
                  (params) => {
                    params.set("jours", jours);

                    return params;
                  },
                  { preventScrollReset: true },
                );
            }}
          >
            {[7, 30, 90].map((n) => (
              <ToggleGroupItem
                key={n}
                value={String(n)}
                aria-label={t("{n} jours", { n })}
              >
                {t("{n} j", { n })}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
      </div>
      <div
        className="grid grid-cols-2 gap-2 sm:gap-4 lg:grid-cols-4"
        aria-busy={refreshing}
      >
        <Indicator
          label={t("Facturé sur {n} j (HTVA)", { n: days })}
          data={kpis.invoiced}
          periodTotal
          currency
          to={`/app/a-facturer?facture=${days}`}
        />
        <Indicator
          label={t("À facturer (HTVA)")}
          data={kpis.toInvoice}
          currency
          to="/app/a-facturer#signed"
        />
        <Indicator
          label={t("Signatures en retard")}
          data={kpis.lateSignatures}
          alert
          to="/app/a-facturer#accepted"
        />
        <Indicator
          label={t("Devis sans réponse")}
          data={kpis.unanswered}
          to="/app/devis?status=sent"
        />
      </div>
    </>
  );
}

export function AdminTasks({
  todos, total, partial, late,
}: {
  todos: Tranche<AdminRow>;
  total: number;
  partial: boolean;
  late: number;
}) {
  const { t } = useT();
  return (
    <section className="dash-section" aria-labelledby="daily-tasks">
      <div className="dash-section-head">
        <h2 id="daily-tasks">
          {total === 1 ? t("1 action à traiter") : total ? t("{n} actions à traiter", { n: total }) : t("À faire")}
        </h2>
        {late > 0 && (
          <Link to="/app/a-facturer#accepted">
            {late === 1 ? t("1 signature en retard") : t("{n} signatures en retard", { n: late })}
          </Link>
        )}
      </div>
      {partial && (
        <p className="notice" role="status">
          <strong>{t("Données partielles")}</strong> · {t("Certaines données sont indisponibles.")}{" "}
          <Link to="/app/devis">{t("Voir les projets")}</Link>
        </p>
      )}
      {!partial && !total && <p className="dash-empty">{t("Aucune action en attente.")}</p>}
      {total > 0 && (
        <>
          <ul className="admin-tasks divide-y divide-border rounded-lg border border-border px-3 sm:px-2">
            {todos.items.map((row) => <TaskRow key={row.key} row={row} />)}
          </ul>
          <VoirPlus page={todos} label={t("Plus de tâches")} />
        </>
      )}
    </section>
  );
}

function TaskRow({ row }: { row: AdminRow }) {
  const { t } = useT();
  const grouped = row.actions.length > 1;
  const identity = (
    <span className="col-start-1 grid min-w-0 gap-1 wrap-anywhere sm:col-start-2">
      <span className="block max-w-(--mesure) text-sm">{row.title}</span>
      <span
        className="block max-w-(--mesure) text-xs text-muted-foreground"
        title={row.groupMeta ? `${t("Architecte")} · ${row.groupMeta}` : undefined}
      >
        {[row.number, row.group].filter(Boolean).join(" · ")}
        {row.groupMeta && <span className="sr-only"> · {t("Architecte")} {row.groupMeta}</span>}
      </span>
    </span>
  );

  return (
    <li>
      {grouped && <div className="pt-3 sm:px-3">{identity}</div>}
      {row.actions.map((action) => (
        <Link
          key={action.key}
          to={action.href}
          className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 rounded-md py-3 hover:bg-muted sm:grid-cols-[7rem_minmax(0,1fr)_auto_auto] sm:px-3"
        >
          <span className={`text-sm font-medium ${action.kind === "late" || action.kind === "issue" ? "text-(--warn)" : "text-primary"}`}>
            {t(actions[action.kind])}
          </span>
          {grouped ? <span className="sr-only"> {row.title} {row.number} {row.group}</span> : identity}
          {action.detail && (
            <span className="col-start-1 text-xs text-muted-foreground sm:col-start-3">{action.detail}</span>
          )}
          <ChevronRight className="col-start-2 row-span-full size-4 text-muted-foreground sm:col-start-4" aria-hidden />
        </Link>
      ))}
    </li>
  );
}

export function SupplierSummary({
  receiving, supplier,
}: {
  receiving: { count: number; missingTransfer: number } | null;
  supplier: SupplierBlock;
}) {
  const { t } = useT();
  return (
    <Disclosure
      className="overview-panel"
      id="supplier-orders"
      title={
        receiving?.count
          ? receiving.count === 1
            ? t("1 bon à recevoir dans Shopify")
            : t("{n} bons à recevoir dans Shopify", { n: receiving.count })
          : t("Commandes fournisseurs")
      }
      aside={
        receiving?.missingTransfer
          ? t("{n} sans transfert", { n: receiving.missingTransfer })
          : undefined
      }
    >
      <SupplierOrdersSection block={supplier} />
    </Disclosure>
  );
}
