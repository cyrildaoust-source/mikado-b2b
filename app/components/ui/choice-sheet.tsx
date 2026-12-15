/**
 * Feuille de choix du téléphone (tri, vue, filtre à une valeur ; relecture du
 * 14/12/2026, défaut 73, modèle M7) : un bouton « Trier ⌄ » ouvre une feuille
 * collée en bas (Sheet shadcn), titre et × en haut, une ligne par choix, une
 * coche à droite du choix actif. Le choix s'applique tout de suite et ferme
 * la feuille : pas de bouton de validation.
 *
 *   <ChoiceSheet label="Trier" options={[{ key: "date-desc", label: "Date, récent d'abord", to: "?tri=date-desc", active: true }]} />
 */
import * as React from "react";
import { Link } from "react-router";
import { Check, ChevronDown } from "lucide-react";
import { Button } from "./button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "./sheet";
import { cn } from "~/lib/utils";
import { lastWasPointer } from "~/lib/focus";

export type Choice = {
  key: string;
  label: React.ReactNode;
  active?: boolean;
  /** Lien du choix (adresse de la vue triée)… */
  to?: string;
  /** …ou action immédiate. */
  onSelect?: () => void;
};

export function ChoiceSheet({
  label,
  description,
  options,
  className,
}: {
  label: string;
  description?: string;
  options: Choice[];
  className?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const row =
    "flex min-h-11 w-full items-center justify-between gap-3 rounded-md px-3 text-left text-sm font-normal text-foreground no-underline hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/60 focus-visible:outline-none";
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="outline" className={className}>
          {label}
          <ChevronDown aria-hidden="true" className="text-muted-foreground" />
        </Button>
      </SheetTrigger>
      <SheetContent
        side="bottom"
        className="max-h-[85svh] gap-0 rounded-t-xl pb-[max(1rem,env(safe-area-inset-bottom))]"
        // Focus d'ouverture sur le choix actif (relecture 2, défaut 40),
        // sans anneau après un toucher.
        onOpenAutoFocus={(e) => {
          const root = e.currentTarget as HTMLElement;
          const on = root.querySelector<HTMLElement>("[data-autofocus]");
          if (!on) return;
          e.preventDefault();
          on.focus({ preventScroll: true, focusVisible: !lastWasPointer() } as FocusOptions);
        }}
      >
        <SheetHeader className="pr-12">
          <SheetTitle>{label}</SheetTitle>
          {/* Lecteur d'écran seulement : à l'œil, le choix actif est déjà coché
              dessous (relecture 4, défaut 18). */}
          <SheetDescription className="sr-only">{description ?? label}</SheetDescription>
        </SheetHeader>
        <ul className="m-0 flex list-none flex-col gap-0.5 overflow-y-auto p-2 pt-0">
          {options.map((o) => {
            const body = (
              <>
                <span className={cn(o.active && "font-medium")}>{o.label}</span>
                {o.active && <Check aria-hidden="true" className="size-4 text-primary" />}
              </>
            );
            return (
              <li key={o.key}>
                {o.to ? (
                  <Link
                    to={o.to}
                    replace
                    preventScrollReset
                    aria-current={o.active ? "true" : undefined}
                    data-autofocus={o.active ? "" : undefined}
                    className={row}
                    onClick={() => setOpen(false)}
                  >
                    {body}
                  </Link>
                ) : (
                  <Button
                    variant="ghost"
                    aria-pressed={o.active}
                    data-autofocus={o.active ? "" : undefined}
                    className={cn(row, "h-auto")}
                    onClick={() => {
                      o.onSelect?.();
                      setOpen(false);
                    }}
                  >
                    {body}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      </SheetContent>
    </Sheet>
  );
}
