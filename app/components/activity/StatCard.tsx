import type { ReactNode } from "react";
import { cn } from "~/lib/utils";
import { Sparkline } from "../Sparkline";

/**
 * Chiffre clé d'une page de suivi (Activité, Parrainage), au dessin des
 * cartes de l'accueil : libellé 14 px, valeur 24 px graisse 600, courbe
 * facultative. Une carte à zéro est atténuée et n'a pas de courbe, une ligne
 * plate ne disant rien (relecture du 15/12/2026, défauts 7 et 21).
 */
export function StatCard({
  label,
  value,
  zero,
  extra,
  trend,
}: {
  label: string;
  value: ReactNode;
  /** La valeur vaut zéro : carte atténuée, sans courbe. */
  zero: boolean;
  /** Complément en petit après la valeur (« / 5 »). */
  extra?: ReactNode;
  /** 12 dernières semaines. */
  trend?: number[];
}) {
  const showTrend = !zero && trend && trend.some((v) => v > 0);
  return (
    <div
      className={cn(
        "flex min-w-0 flex-col gap-1.5 rounded-xl border border-border bg-card p-3 min-[480px]:p-4",
        zero && "border-dashed bg-transparent",
      )}
    >
      <dt className="truncate text-xs text-muted-foreground min-[480px]:text-sm">{label}</dt>
      <dd
        className={cn(
          "m-0 text-lg leading-tight font-semibold tabular-nums min-[480px]:text-2xl",
          zero && "font-normal text-muted-foreground",
        )}
      >
        {value}
        {extra && <span className="text-sm font-normal text-muted-foreground">{extra}</span>}
      </dd>
      {showTrend && (
        <dd className="m-0 mt-auto grid gap-0.5 pt-1 max-[479px]:hidden">
          <Sparkline values={trend} label="12 dernières semaines" />
          <span className="flex justify-between text-xs text-muted-foreground">
            <span>12 sem.</span>
            <span>auj.</span>
          </span>
        </dd>
      )}
    </div>
  );
}

/** Rangée de chiffres clés : 2 colonnes sur téléphone, 4 au plus. */
export function StatGrid({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <dl
      aria-label={label}
      className="m-0 grid grid-cols-2 gap-3 lg:grid-cols-[repeat(auto-fit,minmax(12rem,1fr))]"
    >
      {children}
    </dl>
  );
}
