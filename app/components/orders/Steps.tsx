import { cn } from "~/lib/utils";

/**
 * Frise d'étapes datées (W4 Midday, M3 On) : la même pour le tiroir d'une
 * facture (Accepté → Contresigné → Facturé → Payé) et pour chaque commande
 * marque sur la fiche (Commandé → Arrivé → Livré). Une pastille pleine pour
 * une étape faite, cerclée pour l'étape en cours, grise pour la suite ; la
 * date ou la précision dessous.
 */
export type Step = { label: string; at: string | null; note?: string; warn?: boolean };

export function Steps({
  steps,
  day,
  horizontal = false,
  label,
}: {
  steps: Step[];
  day: (iso: string) => string;
  /** En ligne (commande marque) ; sinon en colonne (tiroir). */
  horizontal?: boolean;
  label?: string;
}) {
  const current = steps.findIndex((s) => !s.at);
  return (
    <ol
      aria-label={label}
      className={cn(
        "m-0 list-none p-0",
        horizontal ? "grid grid-flow-col auto-cols-fr gap-2" : "grid gap-0",
      )}
    >
      {steps.map((s, i) => {
        const done = !!s.at;
        const now = i === current;
        const last = i === steps.length - 1;
        const dot = (
          <span
            aria-hidden="true"
            className={cn(
              "relative z-[1] mt-0.5 size-4 shrink-0 rounded-full border-2",
              done
                ? "border-primary bg-primary"
                : now
                  ? s.warn
                    ? "border-(--warn) bg-background"
                    : "border-primary bg-background"
                  : "border-border bg-background",
            )}
          />
        );
        const text = (
          <div className="min-w-0">
            <p className={cn("m-0 text-sm", done || now ? "font-medium text-foreground" : "text-muted-foreground")}>
              {s.label}
              <span className="sr-only">{done ? " : fait" : now ? " : étape en cours" : " : à venir"}</span>
            </p>
            <p className={cn("m-0 text-xs text-muted-foreground", s.warn && "font-medium text-(--warn)")}>
              {[s.at ? day(s.at) : null, s.note].filter(Boolean).join(" · ")}
            </p>
          </div>
        );
        return horizontal ? (
          <li key={s.label} className="relative grid min-w-0 content-start gap-1">
            {!last && (
              <span
                aria-hidden="true"
                className={cn("absolute top-[calc(0.125rem+0.5rem-0.5px)] right-[-0.5rem] left-4 h-px", done ? "bg-primary" : "bg-border")}
              />
            )}
            {dot}
            {text}
          </li>
        ) : (
          <li key={s.label} className="relative grid grid-cols-[1rem_minmax(0,1fr)] gap-x-3 pb-4 last:pb-0">
            {!last && (
              <span
                aria-hidden="true"
                className={cn("absolute top-4 bottom-0 left-[calc(0.5rem-0.5px)] w-px", done ? "bg-primary" : "bg-border")}
              />
            )}
            {dot}
            {text}
          </li>
        );
      })}
    </ol>
  );
}
