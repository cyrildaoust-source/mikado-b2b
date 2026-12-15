/**
 * Carte de chiffre clé, unique dans l'outil (relecture 2, défaut 7 ; Mobbin W1
 * Whop, Stripe) : Accueil, À facturer, Activité, Parrainage. Libellé 14 px
 * atténué, valeur 24 px graisse 600, écart en pastille avec la même période
 * de comparaison partout, courbe facultative. Libellé sur deux lignes au
 * plus, jamais coupé au milieu ; une colonne sous 360 px, où deux cartes ne
 * laissent pas la place d'un montant, valeur en 20 px sous 480 px
 * (relecture 3, défauts 2 et 10). Pas de courbe sous un zéro ni
 * pour une série plate à zéro. tests/systeme.test.ts refuse une seconde
 * variante (`dash-stat`, `ref-stat`, `admin-kpi` dans un écran).
 *
 *   <KpiGrid>
 *     <KpiCard label="Facturé ce mois" value={money(v)} delta={{ text: "+12 %", tone: "good" }} trend={t} to="/app/a-facturer" />
 *   </KpiGrid>
 */
import type { ReactNode } from "react";
import { Link } from "react-router";
import { cn } from "~/lib/utils";
import { useT } from "~/i18n/react";
import { Sparkline } from "../Sparkline";

export type KpiDelta = {
  /** « +12 % », « −3 », « stable ». */
  text: string;
  tone: "good" | "bad" | "neutral";
};

/** Période de comparaison, la même sur toutes les cartes. */
export const KPI_COMPARE = "vs mois préc.";

export function KpiGrid({ children, className, label }: { children: ReactNode; className?: string; label?: string }) {
  return (
    <div
      role={label ? "group" : undefined}
      aria-label={label}
      className={cn("grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 sm:grid-cols-[repeat(auto-fit,minmax(11rem,1fr))]", className)}
    >
      {children}
    </div>
  );
}

export function KpiCard({
  label,
  value,
  count,
  delta,
  trend,
  foot,
  to,
  current,
  alert = false,
  zero = false,
  title,
  compare,
}: {
  label: string;
  value: ReactNode;
  /** Nombre gris à droite du libellé (lignes du groupe). */
  count?: number;
  delta?: KpiDelta | null;
  /** 12 semaines ; aucune courbe si la valeur ou la série est à zéro. */
  trend?: number[];
  /** Petite ligne sous la valeur (« HTVA », « 2 en retard »). */
  foot?: ReactNode;
  to?: string;
  /** Carte qui filtre la page : vraie quand le filtre est posé. */
  current?: boolean;
  /** Une alerte en cours : la petite ligne passe à l'orange (la valeur, sans petite ligne). */
  alert?: boolean;
  /** Valeur nulle : chiffre atténué, sans courbe. */
  zero?: boolean;
  title?: string;
  /** Période de comparaison affichée après l'écart, par défaut « vs mois préc. ». */
  compare?: string;
}) {
  const { t } = useT();
  // Pas de courbe plate : seulement si la série a bougé.
  const curve = !zero && trend && trend.some((v) => v !== trend[0]);
  const body = (
    <>
      <span className="flex min-w-0 items-baseline justify-between gap-2 text-sm text-muted-foreground">
        <span className="line-clamp-2 min-w-0" title={label}>
          {label}
        </span>
        {count !== undefined && <span className="tabular-nums">{count}</span>}
      </span>
      <strong className={cn("min-w-0 text-2xl leading-tight font-semibold tabular-nums [overflow-wrap:anywhere] max-[479px]:text-xl", zero && "text-muted-foreground", alert && foot === undefined && "text-(--warn)")}>
        {value}
      </strong>
      {delta && (
        <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
          <span
            className={cn(
              "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap tabular-nums",
              delta.tone === "good"
                ? "bg-(--ok-bg) text-(--ok)"
                : delta.tone === "bad"
                  ? "bg-(--danger-soft) text-destructive"
                  : "bg-muted text-muted-foreground",
            )}
          >
            {delta.text}
          </span>
          <span className="text-xs whitespace-nowrap text-muted-foreground">{compare ?? t(KPI_COMPARE)}</span>
        </span>
      )}
      {foot !== undefined && (
        <span className={cn("text-xs text-muted-foreground", alert && "font-medium text-(--warn)")}>{foot}</span>
      )}
      {curve && (
        <span className="mt-auto grid gap-0.5 pt-1 max-[479px]:hidden">
          <Sparkline values={trend} label={t("12 dernières semaines")} />
          <span className="flex justify-between text-xs text-muted-foreground">
            <span>{t("12 sem.")}</span>
            <span>{t("auj.")}</span>
          </span>
        </span>
      )}
    </>
  );
  const box =
    "kpi-card flex min-w-0 flex-col gap-1 rounded-xl border border-border bg-card p-4 text-card-foreground";
  if (!to)
    return (
      <div className={box} title={title}>
        {body}
      </div>
    );
  return (
    <Link
      to={to}
      replace={current !== undefined}
      preventScrollReset={current !== undefined}
      aria-current={current ? "true" : undefined}
      title={title}
      className={cn(
        box,
        "no-underline transition-colors outline-none hover:bg-muted/50 focus-visible:ring-[3px] focus-visible:ring-ring/60",
        current && "border-primary ring-1 ring-primary",
      )}
    >
      {body}
    </Link>
  );
}
