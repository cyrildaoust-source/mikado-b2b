/**
 * Onglets d'une page qui changent l'adresse (vues d'une liste, rayons du
 * catalogue) : le dessin des Tabs shadcn (segments dans un fond gris, actif
 * en blanc), en liens. Un seul composant d'onglets dans l'outil (relecture du
 * 14/12/2026, défaut 36) : Tabs pour des panneaux dans la page, NavTabs pour
 * des vues à leur propre adresse.
 *
 *   <NavTabs label="Vues des devis" items={[{ to: "?vue=tous", label: "Tous", count: 11, active: true }]} />
 */
import type { ReactNode, Ref } from "react";
import { Link } from "react-router";
import { tabsListVariants, tabsTriggerClass } from "./tabs";
import { cn } from "~/lib/utils";

export type NavTab = {
  to: string;
  label: ReactNode;
  /** Compteur gris après le libellé. */
  count?: number;
  active?: boolean;
};

export function NavTabs({
  items,
  label,
  className,
  navRef,
  trailing,
}: {
  items: NavTab[];
  label: string;
  className?: string;
  navRef?: Ref<HTMLElement>;
  /** Élément en fin de liste (menu « Plus de vues »). */
  trailing?: ReactNode;
}) {
  return (
    <nav
      ref={navRef}
      aria-label={label}
      data-slot="tabs"
      data-orientation="horizontal"
      className={cn("group/tabs flex max-w-full overflow-x-auto", className)}
    >
      <div data-slot="tabs-list" data-variant="default" className={cn(tabsListVariants({ variant: "default" }), "w-max")}>
        {items.map((t) => (
          <Link
            key={t.to}
            to={t.to}
            prefetch="intent"
            data-slot="tabs-trigger"
            data-state={t.active ? "active" : "inactive"}
            aria-current={t.active ? "page" : undefined}
            className={cn(...tabsTriggerClass, "flex-none px-3 no-underline")}
          >
            {t.label}
            {t.count !== undefined && (
              <span className="text-xs font-normal tabular-nums text-muted-foreground">{t.count}</span>
            )}
          </Link>
        ))}
        {trailing}
      </div>
    </nav>
  );
}
