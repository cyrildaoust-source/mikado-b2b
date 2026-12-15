import { Link, useLocation, useNavigation } from "react-router";
import { nextSearch, type Tranche } from "../lib/voir-plus";
import { useT } from "../i18n/react";

/**
 * Bouton « Voir plus » sous une liste paginée (`app/lib/voir-plus.ts`).
 *
 * C'est un lien vers la même page avec une tranche de plus : le loader relit
 * la liste, les lignes déjà là restent à leur place et les nouvelles
 * s'ajoutent dessous. La page ne remonte pas (`preventScrollReset`) et
 * l'historique ne garde pas une entrée par clic (`replace`). Pendant le
 * chargement, le libellé ne change pas : le bouton ne change pas de largeur,
 * rien ne bouge autour (PR 241, « sans sauts »). Sans JavaScript, le lien
 * fonctionne comme une adresse ordinaire.
 */
export function VoirPlus({
  page,
  label,
}: {
  page: Omit<Tranche<unknown>, "items"> & { items: readonly unknown[] };
  /** Libellé propre à la liste, déjà traduit ; « Voir plus » par défaut. */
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
        <Link
          to={to}
          preventScrollReset
          replace
          className={loading ? "button is-loading" : "button"}
          aria-busy={loading || undefined}
          onClick={(e) => loading && e.preventDefault()}
        >
          {label || t("Voir plus")}
        </Link>
      )}
      {/* Annonce au lecteur d'écran : le compte change quand la tranche arrive. */}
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
