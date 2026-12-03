import { initials } from "../../domain/account";

const monthYear = new Intl.DateTimeFormat("fr-BE", {
  timeZone: "Europe/Brussels",
  month: "long",
  year: "numeric",
});

/**
 * En-tête de « Mon compte » : la pastille, le nom et l'ancienneté. Le même
 * sur les trois onglets (Cyril, 03/12/2026 : « Mon bureau » le perdait).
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
  return (
    <header className="account-hero">
      <span className="account-hero-mark" aria-hidden="true">
        {initials(name)}
      </span>
      <div>
        <h1>{name}</h1>
        <p>
          {admin ? "Équipe Mikado Deco" : "Compte architecte"}
          {since && ` · depuis ${monthYear.format(new Date(since))}`}
        </p>
      </div>
    </header>
  );
}
