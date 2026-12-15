import { Fragment } from "react";
import { CopyIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "~/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "~/components/ui/tooltip";

/**
 * « FAC/2026/0441-AVOIR-PARTIEL » découpé après chaque « / », « - » ou « . » :
 * le numéro passe à la ligne entre deux segments, jamais au milieu d'un nombre.
 */
export function invoiceNumberParts(number: string): string[] {
  return number.split(/(?<=[/\-.])/).filter(Boolean);
}

/**
 * N° de facture entier, partout (relecture 5, défaut 9) : il passe à la ligne
 * après un séparateur s'il le faut, jamais tronqué. Bouton copier à côté.
 */
export function InvoiceNumber({
  number,
  className,
  copyClassName,
}: {
  number: string;
  className?: string;
  /** Classes du bouton copier (par exemple pour le retirer d'une colonne étroite). */
  copyClassName?: string;
}) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(number);
      toast.success(`${number} copié`);
    } catch {
      toast.error("Copie impossible");
    }
  };
  return (
    <span className={`inline-flex max-w-full items-start gap-1 ${className ?? ""}`}>
      <span className="min-w-0 [overflow-wrap:anywhere]">
        {invoiceNumberParts(number).map((part, i) => (
          <Fragment key={i}>
            {i > 0 && <wbr />}
            {part}
          </Fragment>
        ))}
      </span>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className={`-my-1.5 flex-none text-muted-foreground ${copyClassName ?? ""}`}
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
