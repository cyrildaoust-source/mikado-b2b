import { NavTabs } from "~/components/ui/nav-tabs";
import { useT } from "../../i18n/react";

/**
 * Onglets de la rubrique Échantillons côté Mikado Deco : « Demandes » et
 * « Au magasin », mêmes mots des deux pages (relecture 5, défaut 23).
 */
export function SamplesNav({ current }: { current: "demandes" | "magasin" }) {
  const { t } = useT();
  return (
    <NavTabs
      label={t("Échantillons")}
      items={[
        { to: "/app/echantillons", label: t("Demandes"), active: current === "demandes" },
        { to: "/app/echantillons/magasin", label: t("Au magasin"), active: current === "magasin" },
      ]}
    />
  );
}
