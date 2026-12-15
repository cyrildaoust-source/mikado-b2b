import { Link } from "react-router";
import { useT } from "../../i18n/react";

export type AccountTab = "profil" | "cabinet" | "pratique";

const TABS: { key: AccountTab; label: string; to: string }[] = [
  { key: "profil", label: "Profil", to: "/app/compte" },
  { key: "cabinet", label: "Mon bureau", to: "/app/cabinet" },
  { key: "pratique", label: "Ma pratique", to: "/app/pratique" },
];

export function AccountTabs({ current }: { current: AccountTab }) {
  const { t: tt } = useT();
  return (
    <nav className="account-tabs" aria-label={tt("Mon compte")}>
      {TABS.map((t) => (
        <Link
          key={t.key}
          to={t.to}
          aria-current={t.key === current ? "page" : undefined}
          prefetch="intent"
        >
          {tt(t.label)}
        </Link>
      ))}
    </nav>
  );
}
