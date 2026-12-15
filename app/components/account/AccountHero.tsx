import { INTL, type Lang } from "../../i18n/core";
import { initials } from "../../domain/account";
import { useT } from "../../i18n/react";

const monthYear = (lang: Lang, d: Date) =>
  new Intl.DateTimeFormat(INTL[lang], {
    timeZone: "Europe/Brussels",
    month: "long",
    year: "numeric",
  }).format(d);

export function AccountHero({
  name,
  admin,
  since,
}: {
  name: string;
  admin: boolean;
  since: string | null;
}) {
  const { t, lang } = useT();
  return (
    <header className="account-hero">
      <span className="account-hero-mark" aria-hidden="true">
        {initials(name)}
      </span>
      <div>
        <h1>{name}</h1>
        <p>
          {admin ? t("Administrateur") : t("Compte architecte")}
          {since && t(" · depuis {v1}", { v1: monthYear(lang, new Date(since)) })}
        </p>
      </div>
    </header>
  );
}
