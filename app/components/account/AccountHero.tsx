import { useT } from "../../i18n/react";

/**
 * En-tête des pages de « Mon compte » : le nom de la page, pas celui de la
 * personne (audit du 15/12/2026 : un nom long prenait quatre lignes à 300 px).
 */
export function AccountHero({ title }: { title: string }) {
  const { t } = useT();
  return (
    <header className="account-hero">
      <h1>{t(title)}</h1>
    </header>
  );
}
