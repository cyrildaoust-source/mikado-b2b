/**
 * Date d'une liste (lib/dates.ts) : relatif court, la date complète dans une
 * infobulle (Tooltip shadcn) au survol.
 */
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip";
import { dateComplete, dateListe, toDate } from "~/lib/dates";
import { cn } from "~/lib/utils";

export function DateListe({ value, className }: { value: Date | string | number; className?: string }) {
  const d = toDate(value);
  if (Number.isNaN(d.getTime())) return null;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <time dateTime={d.toISOString()} className={cn("whitespace-nowrap tabular-nums", className)}>
          {dateListe(d)}
        </time>
      </TooltipTrigger>
      <TooltipContent>{dateComplete(d)}</TooltipContent>
    </Tooltip>
  );
}
