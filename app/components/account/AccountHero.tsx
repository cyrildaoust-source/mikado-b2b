import { screenIntl } from "../../i18n/core";
import { initials } from "../../domain/account";
import { useT } from "../../i18n/react";

// Format relu à chaque appel : la langue de l'écran peut changer (13/12/2026).
const monthYear = {
  format: (d: Date) => new Intl.DateTimeFormat(screenIntl(), {
  timeZone: "Europe/Brussels",
  month: "long",
  year: "numeric",
}).format(d),
};

/**
 * En-tête de « Mon compte » : la pastille, le nom et l'ancienneté. Le même
 * sur les deux onglets (Cyril, 03/12/2026 : « Mon bureau » le perdait).
 */
export function AccountHero({
  name,
  admin,
  since,
}: {
  name: string;
  admin: boolean;
  since: string | null;
}) {
  const { t } = useT();
  return (
    <header className="account-hero">
      <span className="account-hero-mark" aria-hidden="true">
        {initials(name)}
      </span>
      <div>
        <h1>{name}</h1>
        <p>
          {admin ? t("Équipe Mikado Deco") : t("Compte architecte")}
          {since && t(" · depuis {v1}", { v1: monthYear.format(new Date(since)) })}
        </p>
      </div>
    </header>
  );
}
