/**
 * Carte de chiffre clé, unique dans l'outil (relecture 2, défaut 7 ; Mobbin W1
 * Whop, Stripe) : Accueil, À facturer, Activité, Parrainage. Libellé 14 px
 * atténué, valeur 24 px graisse 600, écart en pastille avec la même période
 * de comparaison partout, courbe facultative. Libellé sur deux lignes au
 * plus, jamais coupé au milieu ; une colonne sous 360 px, où deux cartes ne
 * laissent pas la place d'un montant, valeur en 20 px sous 480 px
 * (relecture 3, défauts 2 et 10). Cartes homogènes (relecture 4, défaut 11 ;
 * Whop W1) : dès que la série existe, chaque carte a sa courbe et son écart ;
 * sans série, aucune carte de la rangée n'en a, et la rangée reste basse. Une
 * carte vide (valeur et série à zéro) est compacte, sans courbe plate
 * (relecture 5, défaut 19). Jamais de carte seule sur une rangée (défaut 27). tests/systeme.test.ts refuse une seconde
 * variante (`dash-stat`, `ref-stat`, `admin-kpi` dans un écran).
 *
 *   <KpiGrid>
 *     <KpiCard label="Facturé ce mois" value={money(v)} delta={{ text: "+12 %", tone: "good" }} trend={t} to="/app/a-facturer" />
 *   </KpiGrid>
 */
import { Children, isValidElement, useEffect, type ReactNode } from "react";
import { useScrollHint } from "~/lib/scroll-hint";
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

/**
 * Écart entre la période et la précédente, pour une carte : « stable »,
 * « +3 », « −12 % » (`percent`). `better` dit dans quel sens la pastille est
 * verte ; « none » la laisse grise.
 */
export function kpiDelta(
  value: number,
  previous: number,
  {
    better = "up",
    percent = false,
    format = (n) => String(Math.round(n)),
  }: { better?: "up" | "down" | "none"; percent?: boolean; format?: (n: number) => string } = {},
): KpiDelta {
  const diff = value - previous;
  const sign = diff > 0 ? "+" : "−";
  const text =
    diff === 0
      ? "stable"
      : percent && previous > 0
        ? `${sign}${Math.abs(Math.round((diff / previous) * 100))} %`
        : `${sign}${format(Math.abs(diff))}`;
  const good = diff !== 0 && better !== "none" && (diff > 0) === (better === "up");
  const bad = diff !== 0 && better !== "none" && !good;
  return { text, tone: good ? "good" : bad ? "bad" : "neutral" };
}

/**
 * Colonnes de la grille selon le nombre de cartes (relecture 5, défaut 27) :
 * jamais une carte seule sur une rangée orpheline. 3 cartes : une colonne,
 * puis trois ; 4 : deux, puis quatre ; 5 : trois puis deux (grille de six),
 * puis cinq ; au-delà, autant que la largeur en tient.
 */
export function kpiColumns(n: number) {
  if (n <= 1) return "grid-cols-1";
  if (n === 2) return "grid-cols-1 min-[360px]:grid-cols-2";
  if (n === 3) return "grid-cols-1 sm:grid-cols-3";
  if (n === 4) return "grid-cols-1 min-[360px]:grid-cols-2 lg:grid-cols-4";
  if (n === 5)
    return "grid-cols-1 sm:grid-cols-6 sm:*:col-span-2 sm:[&>:nth-child(n+4)]:col-span-3 xl:grid-cols-5 xl:*:col-span-1 xl:[&>:nth-child(n+4)]:col-span-1";
  return "grid-cols-1 min-[360px]:grid-cols-2 sm:grid-cols-[repeat(auto-fit,minmax(11rem,1fr))]";
}

/**
 * `rail` (relecture 7, défauts 15 et 16) : sur téléphone, les cartes passent
 * sur une seule rangée qui défile de côté, avec un fondu au bord, et une carte
 * vide s'efface ; le contenu de la page vient tout de suite après.
 * `rail="etroit"` (relecture 8, défaut 7) : la même rangée sous 360 px
 * seulement ; au-dessus, la grille de deux colonnes tient déjà.
 */
export function KpiGrid({
  children,
  className,
  label,
  rail = false,
}: {
  children: ReactNode;
  className?: string;
  label?: string;
  rail?: boolean | "etroit";
}) {
  const n = Children.toArray(children).filter(isValidElement).length;
  const ref = useScrollHint<HTMLDivElement>();
  // Rangée qui déborde : atteignable au clavier pour la faire défiler.
  useEffect(() => {
    const el = ref.current;
    if (!rail || !el || typeof ResizeObserver === "undefined") return;
    const update = () => {
      const scrolls = el.scrollWidth - el.clientWidth > 1;
      if (scrolls) el.setAttribute("tabindex", "0");
      else el.removeAttribute("tabindex");
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [rail, ref]);
  return (
    <div
      ref={rail ? ref : undefined}
      role={label ? "group" : undefined}
      aria-label={label}
      data-kpi-grid={n}
      data-kpi-rail={rail || undefined}
      // Les colonnes viennent du nombre de cartes : une classe de colonnes
      // passée par la page ne s'applique plus (twMerge garderait la sienne).
      className={cn(
        "grid gap-3",
        className?.replace(/(^|\s)(\S*:)?grid-cols-\S+/g, ""),
        kpiColumns(n),
        rail === "etroit" &&
          "max-[359px]:-mx-1 max-[359px]:-my-1 max-[359px]:flex max-[359px]:snap-x max-[359px]:overflow-x-auto max-[359px]:px-1 max-[359px]:py-1 max-[359px]:[scrollbar-width:none] max-[359px]:*:w-[min(11rem,62vw)] max-[359px]:*:flex-none max-[359px]:*:snap-start max-[359px]:[&>[data-vide]]:hidden max-[359px]:focus-visible:ring-[3px] max-[359px]:focus-visible:ring-ring/60 max-[359px]:focus-visible:outline-none",
        rail === true &&
          "max-sm:-mx-1 max-sm:-my-1 max-sm:flex max-sm:snap-x max-sm:overflow-x-auto max-sm:px-1 max-sm:py-1 max-sm:[scrollbar-width:none] max-sm:*:w-[min(11rem,62vw)] max-sm:*:flex-none max-sm:*:snap-start max-sm:[&>[data-vide]]:hidden max-sm:focus-visible:ring-[3px] max-sm:focus-visible:ring-ring/60 max-sm:focus-visible:outline-none",
      )}
    >
      {children}
    </div>
  );
}

/** Carte vide : valeur nulle et série toute à zéro (relecture 5, défaut 19). */
export function kpiEmpty(zero: boolean, trend?: number[]) {
  return zero && !!trend && trend.every((v) => v === 0);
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
  span,
}: {
  label: string;
  value: ReactNode;
  /** Nombre gris à droite du libellé (lignes du groupe). */
  count?: number;
  delta?: KpiDelta | null;
  /** Série de la période (12 semaines, ou la période choisie) : courbe
   * toujours tracée, plate comprise, pour que les cartes d'une rangée aient
   * la même hauteur sans vide. */
  trend?: number[];
  /** Petite ligne sous la valeur (« HTVA », « 2 en retard »). */
  foot?: ReactNode;
  to?: string;
  /** Carte qui filtre la page : vraie quand le filtre est posé. */
  current?: boolean;
  /** Une alerte en cours : la petite ligne passe à l'orange (la valeur, sans petite ligne). */
  alert?: boolean;
  /** Valeur nulle : chiffre atténué. */
  zero?: boolean;
  title?: string;
  /** Période de comparaison affichée après l'écart, par défaut « vs mois préc. ». */
  compare?: string;
  /** Début de la courbe, sous elle à gauche : « 30 j » quand la série couvre
   * la période choisie ; « 12 sem. » par défaut. */
  span?: string;
}) {
  const { t } = useT();
  // Rien sur la période (valeur et série à zéro) : carte sans courbe plate
  // ni « stable » ; elle prend la hauteur de sa rangée, libellé et valeur au
  // même niveau que ses voisines.
  const empty = kpiEmpty(zero, trend);
  const curve = !!trend && trend.length > 1 && !empty;
  if (empty && delta?.tone === "neutral") delta = null;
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
          <Sparkline values={trend} label={span ?? t("12 dernières semaines")} />
          <span className="flex justify-between text-xs text-muted-foreground">
            <span>{span ?? t("12 sem.")}</span>
            <span>{t("auj.")}</span>
          </span>
        </span>
      )}
    </>
  );
  // Toutes les cartes d'une rangée à la même hauteur, valeur en haut, vide
  // ou non (relecture 6, défaut 8, W1 Retool et Whop).
  const box = "kpi-card flex min-w-0 flex-col gap-1 rounded-xl border border-border bg-card p-4 text-card-foreground";
  if (!to)
    return (
      <div className={box} title={title} data-vide={empty || undefined}>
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
      data-vide={empty || undefined}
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
