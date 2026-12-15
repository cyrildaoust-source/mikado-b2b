import { ChevronDown } from "lucide-react";
/**
 * Tri des listes (audit du 14/12/2026, constat 5) : en-têtes cliquables avec
 * flèche et aria-sort, état gardé dans l'adresse (?tri=montant-desc). Sous
 * 700 px, les en-têtes disparaissent : un bouton « Trier ▾ » ouvre un panneau
 * du bas avec les mêmes choix.
 */
import { useRef } from "react";
import { Link, useLocation, useSearchParams } from "react-router";
import { useT } from "../../i18n/react";
import { Button } from "~/components/ui/button";

export type SortKey = "montant" | "date";
export type SortDir = "asc" | "desc";
export type Sort = { key: SortKey; dir: SortDir };

export const SORT_PARAM = "tri";

/** Lit « montant-desc », « date-asc »… ; tout le reste rend le tri par défaut. */
export function readSort(raw: string | null | undefined, fallback: Sort = { key: "date", dir: "desc" }): Sort {
  const m = /^(montant|date)-(asc|desc)$/.exec(raw || "");
  return m ? { key: m[1] as SortKey, dir: m[2] as SortDir } : fallback;
}
export const sortValue = (s: Sort) => `${s.key}-${s.dir}`;

/** Trie une copie de la liste ; une valeur absente passe toujours en dernier. */
export function sortRows<T>(rows: readonly T[], sort: Sort, value: (row: T, key: SortKey) => number | null): T[] {
  const sign = sort.dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = value(a, sort.key),
      y = value(b, sort.key);
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    return (x - y) * sign;
  });
}

/** Tri courant de la page, lu dans l'adresse. */
export function useSort(fallback?: Sort) {
  const [params] = useSearchParams();
  return readSort(params.get(SORT_PARAM), fallback);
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

const LABELS: Record<SortKey, Record<SortDir, string>> = {
  montant: { desc: "Montant : le plus haut d'abord", asc: "Montant : le plus bas d'abord" },
  date: { desc: "Date : la plus récente d'abord", asc: "Date : la plus ancienne d'abord" },
};

/** En-tête de colonne triable : un clic inverse le sens, un autre champ part du plus grand. */
export function SortHeader({
  column,
  sort,
  children,
  className,
}: {
  column: SortKey;
  sort: Sort;
  children: React.ReactNode;
  className?: string;
}) {
  const { t } = useT();
  const href = useSortHref();
  const active = sort.key === column;
  const next: Sort = { key: column, dir: active && sort.dir === "desc" ? "asc" : "desc" };
  return (
    <th
      scope="col"
      className={["lt-sortable", className].filter(Boolean).join(" ")}
      aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}
    >
      <Link to={href(next)} replace preventScrollReset title={t(LABELS[next.key][next.dir])}>
        {children}
        <span className="lt-arrow" aria-hidden="true">
          {active ? (sort.dir === "asc" ? "↑" : "↓") : "↕"}
        </span>
      </Link>
    </th>
  );
}

/**
 * Bouton « Trier ▾ » des petits écrans (ou des listes sans en-tête), qui ouvre
 * un panneau du bas. `always` l'affiche aussi sur grand écran.
 */
export function SortSheet({ sort, always = false }: { sort: Sort; always?: boolean }) {
  const { t } = useT();
  const href = useSortHref();
  const ref = useRef<HTMLDialogElement>(null);
  const choices: Sort[] = [
    { key: "montant", dir: "desc" },
    { key: "montant", dir: "asc" },
    { key: "date", dir: "desc" },
    { key: "date", dir: "asc" },
  ];
  return (
    <div className={`lt-sort${always ? " is-always" : ""}`}>
      <button
        type="button"
        className="lt-sort-button"
        aria-haspopup="dialog"
        onClick={() => ref.current?.showModal()}
      >
        {t("Trier")} <ChevronDown aria-hidden="true" className="size-4" />
      </button>
      <dialog
        ref={ref}
        className="lt-sheet"
        aria-label={t("Trier")}
        onClick={(e) => {
          // Un clic sur le fond referme le panneau.
          if (e.target === e.currentTarget) e.currentTarget.close();
        }}
      >
        <h2>{t("Trier")}</h2>
        <ul>
          {choices.map((c) => {
            const on = c.key === sort.key && c.dir === sort.dir;
            return (
              <li key={sortValue(c)}>
                <Link
                  to={href(c)}
                  replace
                  preventScrollReset
                  aria-current={on ? "true" : undefined}
                  onClick={() => ref.current?.close()}
                >
                  {t(LABELS[c.key][c.dir])}
                </Link>
              </li>
            );
          })}
        </ul>
        <Button variant="outline" type="button" onClick={() => ref.current?.close()}>
          {t("Fermer")}
        </Button>
      </dialog>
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

/**
 * Liste sans tableau (Commandes) : les deux tris en boutons d'en-tête, sur
 * grand écran ; sous 700 px, le bouton « Trier ▾ » prend le relais.
 */
export function SortBar({ sort }: { sort: Sort }) {
  const { t } = useT();
  const href = useSortHref();
  const cols: [SortKey, string][] = [
    ["montant", "Montant HTVA"],
    ["date", "Date"],
  ];
  return (
    <div className="lt-sortbar" role="group" aria-label={t("Trier")}>
      {cols.map(([key, label]) => {
        const active = sort.key === key;
        const next: Sort = { key, dir: active && sort.dir === "desc" ? "asc" : "desc" };
        return (
          <Link
            key={key}
            to={href(next)}
            replace
            preventScrollReset
            aria-current={active ? "true" : undefined}
            title={t(LABELS[next.key][next.dir])}
          >
            {t(label)}
            <span className="lt-arrow" aria-hidden="true">
              {active ? (sort.dir === "asc" ? "↑" : "↓") : "↕"}
            </span>
            {active && (
              <span className="visually-hidden">
                {sort.dir === "asc" ? t("croissant") : t("décroissant")}
              </span>
            )}
          </Link>
        );
      })}
    </div>
  );
}
