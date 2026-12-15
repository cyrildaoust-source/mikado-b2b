/**
 * Explication à la demande (relecture du 15/12/2026, défaut 36) : une icône
 * « i » qui ouvre l'infobulle Radix au survol, au clavier (focus) et au
 * toucher (un appui l'ouvre, un second la ferme). Remplace l'attribut title,
 * invisible au toucher et au clavier.
 */
import * as React from "react";
import { InfoIcon } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip";
import { Button } from "./button";
import { cn } from "~/lib/utils";

export function InfoTip({
  label,
  children,
  className,
}: {
  /** Nom du bouton pour les lecteurs d'écran. */
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  const [open, setOpen] = React.useState(false);
  return (
    <Tooltip open={open} onOpenChange={setOpen}>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={label}
          className={cn("size-6 text-muted-foreground", className)}
          // Radix ferme l'infobulle au clic : on prend la main pour qu'un
          // appui au doigt l'ouvre et un second la ferme.
          onPointerDown={(e) => e.preventDefault()}
          onClick={(e) => {
            e.preventDefault();
            setOpen((o) => !o);
          }}
        >
          <InfoIcon aria-hidden="true" />
        </Button>
      </TooltipTrigger>
      <TooltipContent className="max-w-xs text-balance">{children}</TooltipContent>
    </Tooltip>
  );
}
