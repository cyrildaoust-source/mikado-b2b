import { Link } from "react-router";

// Onglets de « Mon compte » (Cyril, 03/12/2026) : le parrainage et le cabinet
// quittent le menu du haut, qui reste épuré.
export type AccountTab = "activite" | "parrainage" | "cabinet";

const TABS: { key: AccountTab; label: string; to: string }[] = [
  { key: "activite", label: "Activité", to: "/app/compte" },
  {
    key: "parrainage",
    label: "Parrainage",
    to: "/app/compte?onglet=parrainage",
  },
  { key: "cabinet", label: "Mon cabinet", to: "/app/cabinet" },
];

export function AccountTabs({ current }: { current: AccountTab }) {
  return (
    <nav className="account-tabs" aria-label="Mon compte">
      {TABS.map((t) => (
        <Link
          key={t.key}
          to={t.to}
          aria-current={t.key === current ? "page" : undefined}
          prefetch="intent"
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
