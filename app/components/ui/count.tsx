/**
 * Compteur après un titre (« À facturer 3 », relecture du 14/12/2026,
 * défaut 63) : un seul style partout, le chiffre en gris de 13 px après une
 * espace, sans point médian ni parenthèses.
 */
import type { ReactNode } from "react";
import { cn } from "~/lib/utils";

export function Count({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      data-slot="count"
      className={cn("ml-1.5 align-baseline text-[0.8125rem] font-normal tabular-nums text-muted-foreground", className)}
    >
      {children}
    </span>
  );
}
