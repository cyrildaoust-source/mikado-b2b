import type { ReactNode } from "react";
import { Link, useLocation, useNavigation } from "react-router";
import { nextSearch, type Tranche } from "../lib/voir-plus";
import { useT } from "../i18n/react";
import { Button } from "./ui/button";

export function VoirPlus({
  page,
  label,
}: {
  page: Omit<Tranche<unknown>, "items"> & { items: readonly unknown[] };
  label?: string;
}) {
  const { t } = useT();
  const location = useLocation();
  const navigation = useNavigation();
  const shown = page.items.length;
  if (!page.more && page.pages === 1) return null;
  const to = {
    pathname: location.pathname,
    search: nextSearch(location.search, page.key, page.pages),
  };
  const loading =
    navigation.state !== "idle" &&
    navigation.location?.pathname === to.pathname &&
    navigation.location.search === to.search;
  return (
    <div className="voir-plus">
      {page.more && (
        <Button asChild variant="ghost" className={loading ? "is-loading" : undefined}>
          <Link
            to={to}
            preventScrollReset
            replace
            aria-busy={loading || undefined}
            aria-disabled={loading || undefined}
            onClick={(event) => loading && event.preventDefault()}
          >
            {label || t("Voir plus")}
          </Link>
        </Button>
      )}
      <span className="voir-plus-compte" role="status">
        {page.total !== null
          ? t("{shown} sur {total}", { shown, total: page.total })
          : page.more
            ? ""
            : t("Tout est affiché")}
      </span>
    </div>
  );
}

export function ListActions({ children, shown, total }: { children: ReactNode; shown?: number; total?: number }) {
  const { t } = useT();

  return (
    <div className="voir-plus">
      {children}
      {shown !== undefined && total !== undefined && (
        <span className="voir-plus-compte" role="status">{t("{shown} sur {total}", { shown, total })}</span>
      )}
    </div>
  );
}

/** Première vue d'une liste paginée. L'adresse conserve la liste ouverte au
 * retour d'une fiche. Les listes longues passent ensuite à la pagination numérotée. */
export function useListPreview<T>(items: T[], limit: number, total: number, full = false) {
  const { t } = useT();
  const { pathname, search } = useLocation();
  const params = new URLSearchParams(search);
  const expanded = params.has("liste");
  const short = !full && items.length > limit && !expanded;

  if (expanded) params.delete("liste");
  else params.set("liste", "complete");

  return {
    items: short ? items.slice(0, limit) : items,
    short,
    toggle: !full && items.length > limit && (
      <ListActions shown={short ? limit : items.length} total={total}>
        <Link className="button" to={{ pathname, search: params.toString() }} preventScrollReset replace>
          {expanded ? t("Réduire") : t("Voir plus")}
        </Link>
      </ListActions>
    ),
  };
}
