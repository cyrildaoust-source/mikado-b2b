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
