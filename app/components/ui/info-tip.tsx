/**
 * Explication à la demande (relecture 2, défaut 27) : une icône « i » qui
 * ouvre une infobulle Radix au survol, au focus clavier et au toucher, au
 * lieu d'une phrase posée sur l'écran ou d'un attribut `title`.
 *
 *   <h2>Relevés <InfoTip>Un relevé reprend…</InfoTip></h2>
 */
import * as React from "react";
import { InfoIcon } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip";
import { useT } from "~/i18n/react";
import { cn } from "~/lib/utils";

export function InfoTip({ children, label, className }: { children: React.ReactNode; label?: string; className?: string }) {
  const { t } = useT();
  const [open, setOpen] = React.useState(false);
  return (
    <Tooltip open={open} onOpenChange={setOpen}>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label ?? t("Explication")}
          onClick={() => setOpen((o) => !o)}
          className={cn(
            "relative inline-grid size-5 place-items-center rounded-full align-middle text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/60 after:absolute after:-inset-1 after:content-[''] pointer-coarse:after:-inset-3",
            className,
          )}
        >
          <InfoIcon aria-hidden="true" className="size-4" />
        </button>
      </TooltipTrigger>
      <TooltipContent className="max-w-72 text-pretty">{children}</TooltipContent>
    </Tooltip>
  );
}
