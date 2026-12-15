/**
 * Tri des listes : un seul mode dans tout l'outil (relecture 2, défaut 8).
 * Sur ordinateur, l'en-tête de colonne trie (flèche après le libellé,
 * aria-sort) ; sous 700 px, les en-têtes disparaissent et un bouton « Trier »
 * ouvre une feuille du bas avec les mêmes choix. L'état vit dans l'adresse
 * (?tri=montant-desc).
 *
 *   <SortHeader column="montant" sort={sort} align="right">Montant HTVA</SortHeader>
 *   <SortSheet sort={sort} columns={[{ key: "projet", label: "Projet", kind: "text" }, …]} />
 *
 * Une liste sans tableau (Commandes) prend `SortLabel` dans sa ligne d'en-tête,
 * avec la classe `HEAD_CELL` ; plus de menu « Trier par ».
 */
import { Link, useLocation, useSearchParams } from "react-router";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { useT } from "../../i18n/react";
import { cn } from "~/lib/utils";
import { HEAD_CELL, TableHead } from "~/components/ui/table";
import { ChoiceSheet } from "~/components/ui/choice-sheet";

export { HEAD_CELL };

export type SortKey = string;
export type SortDir = "asc" | "desc";
export type Sort = { key: SortKey; dir: SortDir };
/** Nature d'une colonne : fixe le premier sens et les libellés du tri.
 * `step` : un statut, rangé dans l'ordre des étapes (Brouillon → Payé), pas
 * dans l'ordre alphabétique (relecture 3, défaut 30). */
export type SortKind = "amount" | "date" | "text" | "step";
export type SortColumn = { key: SortKey; label: string; kind: SortKind };

export const SORT_PARAM = "tri";

/** Colonnes communes : montant et date. */
export const DEFAULT_COLUMNS: SortColumn[] = [
  { key: "montant", label: "Montant", kind: "amount" },
  { key: "date", label: "Date", kind: "date" },
];

/** Lit « montant-desc », « projet-asc »… ; tout le reste rend le tri par défaut. */
export function readSort(
  raw: string | null | undefined,
  fallback: Sort = { key: "date", dir: "desc" },
  keys: readonly string[] = DEFAULT_COLUMNS.map((c) => c.key),
): Sort {
  const m = /^([a-z]+)-(asc|desc)$/.exec(raw || "");
  return m && keys.includes(m[1]) ? { key: m[1], dir: m[2] as SortDir } : fallback;
}
export const sortValue = (s: Sort) => `${s.key}-${s.dir}`;

/** Trie une copie de la liste ; une valeur absente passe toujours en dernier. */
export function sortRows<T>(
  rows: readonly T[],
  sort: Sort,
  value: (row: T, key: SortKey) => number | string | null,
): T[] {
  const sign = sort.dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = value(a, sort.key),
      y = value(b, sort.key);
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    if (typeof x === "string" || typeof y === "string")
      return String(x).localeCompare(String(y), "fr", { sensitivity: "base" }) * sign;
    return (x - y) * sign;
  });
}

/** Tri courant de la page, lu dans l'adresse. */
export function useSort(fallback?: Sort, keys?: readonly string[]) {
  const [params] = useSearchParams();
  return readSort(params.get(SORT_PARAM), fallback, keys);
}

/** Adresse de la page avec un autre tri ; la pagination repart de 1. */
function useSortHref() {
  const { pathname, search } = useLocation();
  return (s: Sort) => {
    const p = new URLSearchParams(search);
    p.set(SORT_PARAM, sortValue(s));
    p.delete("page");
    return `${pathname}?${p}`;
  };
}

/** Premier sens d'une colonne : A → Z pour un texte, le plus grand d'abord sinon. */
const firstDir = (kind: SortKind): SortDir => (kind === "text" || kind === "step" ? "asc" : "desc");
const kindOf = (key: SortKey): SortKind =>
  key === "montant" ? "amount" : key === "date" ? "date" : "text";

type Tr = (s: string, v?: Record<string, string>) => string;

/** Libellé d'un choix de tri : « Montant : le plus haut d'abord »… */
export function sortLabel(c: SortColumn, dir: SortDir, t: Tr = (s, v) => s.replace("{v1}", v?.v1 ?? "")) {
  const v1 = t(c.label);
  if (c.kind === "amount")
    return dir === "desc" ? t("{v1} : le plus haut d'abord", { v1 }) : t("{v1} : le plus bas d'abord", { v1 });
  if (c.kind === "date")
    return dir === "desc" ? t("{v1} : la plus récente d'abord", { v1 }) : t("{v1} : la plus ancienne d'abord", { v1 });
  if (c.kind === "step")
    return dir === "asc"
      ? t("{v1} : premières étapes d'abord", { v1 })
      : t("{v1} : dernières étapes d'abord", { v1 });
  return dir === "asc" ? t("{v1} : de A à Z", { v1 }) : t("{v1} : de Z à A", { v1 });
}

/** Libellé et flèche après lui ; un clic inverse le sens, une autre colonne part de son premier sens. */
function SortControl({
  column,
  sort,
  kind,
  children,
  align = "left",
  label: name,
}: {
  column: SortKey;
  sort: Sort;
  kind: SortKind;
  children: React.ReactNode;
  align?: "left" | "right";
  label?: string;
}) {
  const { t } = useT();
  const href = useSortHref();
  const active = sort.key === column;
  const next: Sort = { key: column, dir: active ? (sort.dir === "desc" ? "asc" : "desc") : firstDir(kind) };
  const label = name ?? (typeof children === "string" ? children : column);
  const Arrow = active ? (sort.dir === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown;
  // Premier en-tête, au bord du tableau : sans marge négative, et l'anneau
  // tracé à l'intérieur du lien, que le conteneur défilant ne rogne plus
  // (relecture 7, défaut 21 ; relecture 8, défaut 10).
  return (
    <Link
      to={href(next)}
      replace
      preventScrollReset
      title={sortLabel({ key: column, label, kind }, next.dir, t)}
      className={cn(
        "-mx-1 inline-flex min-h-6 [th:first-child>&]:ml-0 [th:first-child>&]:focus-visible:ring-inset items-center gap-1 rounded-sm px-1 text-inherit no-underline outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/60",
        align === "right" && "justify-end",
        active && "text-foreground",
      )}
    >
      {children}
      <Arrow aria-hidden="true" className={cn("size-3.5 shrink-0", !active && "opacity-50")} />
    </Link>
  );
}

/** En-tête de colonne triable : le TableHead commun, avec le tri dedans. */
export function SortHeader({
  column,
  sort,
  children,
  className,
  kind,
  align,
  label,
}: {
  column: SortKey;
  sort: Sort;
  children: React.ReactNode;
  /** Nom de la colonne pour l'infobulle, quand l'en-tête n'est pas un texte seul. */
  label?: string;
  className?: string;
  /** Nature de la colonne ; par défaut, lue dans la clé (montant, date, sinon texte). */
  kind?: SortKind;
  /** Colonne de montant : alignée à droite. */
  align?: "left" | "right";
  /** Ancien paramètre, sans effet : tous les en-têtes sont des TableHead. */
  ui?: boolean;
}) {
  const k = kind ?? kindOf(column);
  const right = align === "right" || (align === undefined && k === "amount");
  const active = sort.key === column;
  return (
    <TableHead
      scope="col"
      className={cn(right && "text-right", className)}
      aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}
    >
      <SortControl column={column} sort={sort} kind={k} align={right ? "right" : "left"} label={label}>
        {children}
      </SortControl>
    </TableHead>
  );
}

/** Tri dans la ligne d'en-tête d'une liste sans tableau (cellule `HEAD_CELL`). */
export function SortLabel({
  column,
  sort,
  children,
  kind,
  align,
}: {
  column: SortKey;
  sort: Sort;
  children: React.ReactNode;
  kind?: SortKind;
  align?: "left" | "right";
}) {
  const k = kind ?? kindOf(column);
  return (
    <SortControl column={column} sort={sort} kind={k} align={align ?? (k === "amount" ? "right" : "left")}>
      {children}
    </SortControl>
  );
}

/**
 * Bouton « Trier » des petits écrans : la feuille de choix commune
 * (ChoiceSheet), coche à droite du choix actif, focus d'ouverture sur lui.
 * `always` l'affiche aussi sur grand écran.
 */
export function SortSheet({
  sort,
  always = false,
  columns = DEFAULT_COLUMNS,
}: {
  sort: Sort;
  always?: boolean;
  columns?: SortColumn[];
}) {
  const { t } = useT();
  const href = useSortHref();
  const current = columns.find((c) => c.key === sort.key) ?? columns[0];
  const options = columns.flatMap((c) => {
    const first = firstDir(c.kind);
    const dirs: SortDir[] = [first, first === "asc" ? "desc" : "asc"];
    return dirs.map((dir) => ({
      key: `${c.key}-${dir}`,
      label: sortLabel(c, dir, t),
      to: href({ key: c.key, dir }),
      active: c.key === sort.key && dir === sort.dir,
    }));
  });
  return (
    <div className={`lt-sort${always ? " is-always" : ""}`}>
      <ChoiceSheet
        label={t("Trier")}
        description={current ? sortLabel(current, sort.dir, t) : undefined}
        options={options}
        className="h-8 gap-1.5 px-3 text-sm"
      />
    </div>
  );
}

/**
 * Pour `shouldRevalidate` d'une page triée à l'écran : vrai quand seule la
 * valeur de ?tri change, sans envoi de formulaire.
 */
export function onlySortChanged({
  currentUrl,
  nextUrl,
  formMethod,
}: {
  currentUrl: URL;
  nextUrl: URL;
  formMethod?: string;
}) {
  if (formMethod || currentUrl.pathname !== nextUrl.pathname) return false;
  const strip = (u: URL) => {
    const p = new URLSearchParams(u.search);
    p.delete(SORT_PARAM);
    p.sort();
    return p.toString();
  };
  return strip(currentUrl) === strip(nextUrl) && currentUrl.search !== nextUrl.search;
}
