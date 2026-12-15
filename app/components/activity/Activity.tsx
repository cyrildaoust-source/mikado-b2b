import { NEXT_STEP, type Halt, type JourneyStep, type Signal } from "../../domain/activity";
import { Tooltip, TooltipContent, TooltipTrigger } from "~/components/ui/tooltip";

const TZ = "Europe/Brussels";
const DAY = 86_400_000;

const dayKey = (d: Date) =>
  d.toLocaleDateString("fr-CA", { timeZone: TZ }); // AAAA-MM-JJ

export const hour = (d: Date | string) =>
  new Date(d).toLocaleTimeString("fr-BE", {
    timeZone: TZ,
    hour: "2-digit",
    minute: "2-digit",
  });

export const date = (d: Date | string) =>
  new Date(d).toLocaleDateString("fr-BE", {
    timeZone: TZ,
    day: "numeric",
    month: "short",
    year: "numeric",
  });

/** « aujourd'hui à 14:05 », « hier à 9:12 », « il y a 5 jours », « jamais ». */
export function seen(d: Date | string | null | undefined, now = new Date()) {
  if (!d) return <span className="muted">Jamais</span>;
  const at = new Date(d);
  const today = dayKey(now),
    yesterday = dayKey(new Date(now.getTime() - DAY));
  const k = dayKey(at);
  if (k === today) return `aujourd'hui à ${hour(at)}`;
  if (k === yesterday) return `hier à ${hour(at)}`;
  const days = Math.floor((now.getTime() - at.getTime()) / DAY);
  return (
    <span title={`${date(at)} à ${hour(at)}`}>
      {days < 31 ? `il y a ${days} jours` : date(at)}
    </span>
  );
}

/** Une pastille par étape du parcours : pleine si franchie, infobulle par étape (constat 74). */
export function Steps({
  steps,
  reached,
}: {
  steps: JourneyStep[];
  reached: number;
}) {
  return (
    <span
      className="activity-steps"
      role="img"
      aria-label={`${reached} étapes sur ${steps.length}`}
    >
      {steps.map((s, i) => (
        <Tooltip key={s.key}>
          <TooltipTrigger asChild>
            <span
              className={
                i < reached
                  ? "is-done size-2.5 rounded-full border border-foreground bg-foreground"
                  : s.at
                    ? "is-skipped size-2.5 rounded-full border border-muted-foreground bg-muted-foreground/40"
                    : "size-2.5 rounded-full border border-muted-foreground/40 bg-background"
              }
            />
          </TooltipTrigger>
          <TooltipContent>
            {s.label}
            {s.at ? ` · ${date(s.at)}` : " · pas encore"}
          </TooltipContent>
        </Tooltip>
      ))}
    </span>
  );
}

/** « Prochaine étape : figer un PDF · depuis 6 j ». */
export function StepHalt({ halt }: { halt: Halt }) {
  if (!halt.next)
    return <small className="activity-halt is-done">Parcours complet</small>;
  return (
    <small className="activity-halt">
      Prochaine étape : <strong>{NEXT_STEP[halt.next.key]}</strong>
      {halt.last && halt.days !== null && halt.days > 0 && <> · depuis {halt.days} j</>}
    </small>
  );
}

const TONE = {
  warn: "warning",
  error: "critical",
  info: "info",
} as const satisfies Record<Signal["tone"], string>;

export function SignalBadges({ signals }: { signals: Signal[] }) {
  if (!signals.length) return null;
  return (
    <span className="activity-signals">
      {signals.map((s) => (
        <s-badge key={s.text} tone={TONE[s.tone]}>
          {s.text}
        </s-badge>
      ))}
    </span>
  );
}
