import { ArrowRight, LoaderCircle } from "lucide-react";
import { useT } from "../../i18n/react";
import { Link, useNavigation, useSearchParams } from "react-router";
import type {
  AdminKpis,
  AdminRow,
  Kpi,
} from "../../services/admin-home.server";
import type { SupplierBlock } from "../../domain/supplier-orders";
import { money } from "../../domain/format";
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
  alert = false,
}: {
  label: string;
  data: Kpi;
  to: string;
  currency?: boolean;
  alert?: boolean;
}) {
  const points = sparkPoints(data.trend, 240, 24)
    .map(({ x, y }) => `${x},${y}`)
    .join(" ");
  const format = (n: number) => (currency ? money(n) : String(n));
  const comparison = `${currency && to.includes("facture=") ? "Période précédente" : `Il y a ${data.days} jours`} · ${format(data.previous)}`;
  return (
    <Link
      to={to}
      className="flex min-w-0 flex-col gap-1 rounded-lg p-2 hover:bg-muted sm:p-4"
      title={comparison}
    >
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="mt-auto text-sm font-medium sm:text-2xl tabular-nums wrap-anywhere">
        {format(data.value)}
      </span>
      <span className="sr-only">{comparison}</span>
      <svg
        viewBox="0 0 240 24"
        preserveAspectRatio="none"
        aria-hidden="true"
        className={
          alert && data.value
            ? "h-4 w-full sm:h-6 text-(--warn)"
            : "h-4 w-full sm:h-6 text-primary"
        }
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
    </Link>
  );
}

export function AdminHome({
  kpis,
  todos,
  supplier,
  receiving,
  partial,
}: {
  kpis: AdminKpis;
  todos: Tranche<AdminRow>;
  supplier: SupplierBlock;
  receiving: { count: number; missingTransfer: number } | null;
  partial: boolean;
}) {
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
      {partial && (
        <p role="status">
          Certaines données sont indisponibles.{" "}
          <Link to="/app/devis">Voir les projets</Link>
        </p>
      )}
      <section className="dash-section" aria-labelledby="daily-tasks">
        <div className="dash-section-head">
          <h2 id="daily-tasks">{t("À faire")} <span className="muted">{todos.total}</span></h2>
        </div>
        {!todos.total && <p className="muted">Aucune action en attente.</p>}
        <ul className="admin-tasks">
          {todos.items.map((row) => (
            <li className="admin-task" key={row.key}>
              <span>
                <strong>{row.title}</strong>
                <small>{[row.number, row.group].filter(Boolean).join(" · ")}</small>
              </span>
              {row.groupMeta && (
                <span className="task-owner">
                  <small>{t("Architecte")}</small> {row.groupMeta}
                </span>
              )}
              <div className="task-links">
                {row.actions.map((action) => (
                  <Link key={action.key} className="task-next" to={action.href}>
                    <span className={action.kind === "late" || action.kind === "issue" ? "dash-late" : undefined}>
                      {actions[action.kind]} <ArrowRight size={16} aria-hidden="true" />
                    </span>
                    <span className="sr-only"> {row.title} {row.number}</span>
                    {action.detail && <small>{action.detail}</small>}
                  </Link>
                ))}
              </div>
            </li>
          ))}
        </ul>
        <VoirPlus page={todos} label={t("Plus de tâches")} />
      </section>
      <Disclosure id="supplier-orders" className="overview-panel"
        title={
          receiving?.count
            ? `${receiving.count} bon${receiving.count > 1 ? "s" : ""} à recevoir dans Shopify`
            : "Commandes fournisseurs"
        }
        aside={
          receiving?.missingTransfer
            ? `${receiving.missingTransfer} sans transfert`
            : undefined
        }
      >
        <SupplierOrdersSection block={supplier} />
      </Disclosure>
      <Disclosure id="admin-daily" className="overview-panel" title={t("Statistiques")}>
        <div className="mb-3 flex flex-wrap items-center gap-2 sm:mb-6 sm:gap-3">
          <div className="flex items-center gap-2">
            {refreshing && (
              <span role="status">
                <LoaderCircle aria-hidden className="size-4 animate-spin" />
                <span className="sr-only">Actualisation…</span>
              </span>
            )}
            <ToggleGroup
              spacing={1}
              type="single"
              size="sm"
              aria-label="Période"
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
                  aria-label={`${n} jours`}
                >
                  {n} j
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
        </div>
        <div
          className="grid grid-cols-2 gap-1 sm:gap-4 xl:grid-cols-4"
          aria-busy={refreshing}
        >
          <Indicator
            label={`Facturé sur ${days} j (HTVA)`}
            data={kpis.invoiced}
            currency
            to={`/app/a-facturer?facture=${days}`}
          />
          <Indicator
            label="À facturer (HTVA)"
            data={kpis.toInvoice}
            currency
            to="/app/a-facturer#signed"
          />
          <Indicator
            label="Signatures en retard"
            data={kpis.lateSignatures}
            alert
            to="/app/a-facturer#accepted"
          />
          <Indicator
            label="Envoyés sans réponse"
            data={kpis.unanswered}
            to="/app/devis?status=sent"
          />
        </div>
      </Disclosure>
    </>
  );
}
