import { CopyIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "~/components/ui/button";
import { cn } from "~/lib/utils";
import { Tooltip, TooltipContent, TooltipTrigger } from "~/components/ui/tooltip";

/** « FAC/2026/BXL-UCCLE/…AVOIR-PARTIEL » : début et fin gardés, milieu coupé. */
export function middleEllipsis(text: string, max = 20) {
  if (text.length <= max) return text;
  const tail = Math.ceil((max - 1) / 2) - 1;
  return `${text.slice(0, max - 1 - tail)}…${text.slice(-tail)}`;
}

/**
 * N° de facture sur une ligne (relecture du 14/12/2026, défaut 47) : ellipse
 * au milieu, numéro complet en infobulle et bouton copier. `full` (tiroir,
 * fenêtres) : le numéro entier, à la ligne s'il le faut (relecture 2, défaut 10).
 */
export function InvoiceNumber({
  number,
  className,
  full = false,
}: {
  number: string;
  className?: string;
  /** Tiroir, fenêtre : le numéro entier, qui passe à la ligne s'il le faut
   * (relecture 2, défaut 10). */
  full?: boolean;
}) {
  const short = full ? number : middleEllipsis(number);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(number);
      toast.success(`${number} copié`);
    } catch {
      toast.error("Copie impossible");
    }
  };
  return (
    <span className={`inline-flex max-w-full items-center gap-1 ${full ? "" : "whitespace-nowrap"} ${className ?? ""}`}>
      {short === number ? (
        <span className={full ? "tabular-nums [overflow-wrap:anywhere]" : "tabular-nums"}>{number}</span>
      ) : (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="tabular-nums">
              <span aria-hidden="true">{short}</span>
              <span className="sr-only">{number}</span>
            </span>
          </TooltipTrigger>
          <TooltipContent>{number}</TooltipContent>
        </Tooltip>
      )}
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="-my-1.5 flex-none text-muted-foreground"
            aria-label={`Copier ${number}`}
            onClick={copy}
          >
            <CopyIcon />
          </Button>
        </TooltipTrigger>
        <TooltipContent>Copier le numéro</TooltipContent>
      </Tooltip>
    </span>
  );
}
