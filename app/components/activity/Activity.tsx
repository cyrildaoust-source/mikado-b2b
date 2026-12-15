import { dateFiche } from "~/lib/dates";
import { NEXT_STEP, type Halt, type JourneyStep, type Signal } from "../../domain/activity";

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

export const date = (d: Date | string) => dateFiche(d);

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

/**
 * Parcours d'un architecte en barre de progression nommée (relecture 4,
 * défaut 12, W6 Vercel / Amplitude) : « 13/14 », l'étape la plus avancée en
 * toutes lettres. Une étape plus avancée vaut passage par celles d'avant,
 * comme dans l'entonnoir (domain/activity.ts, funnel).
 */
export function JourneyBar({ steps }: { steps: JourneyStep[] }) {
  let far = -1;
  steps.forEach((s, i) => {
    if (s.at) far = i;
  });
  const done = far + 1;
  const last = far >= 0 ? steps[far] : null;
  return (
    <span className="grid min-w-0 gap-1">
      <span className="flex items-center gap-2">
        <span
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={steps.length}
          aria-valuenow={done}
          aria-valuetext={`${done} étapes sur ${steps.length}${last ? ` : ${last.label}` : ""}`}
          aria-label="Parcours"
          className="h-1.5 w-full max-w-40 overflow-hidden rounded-full bg-muted"
        >
          <span className="block h-full rounded-full bg-primary" style={{ width: `${(done / steps.length) * 100}%` }} />
        </span>
        <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
          {done}/{steps.length}
        </span>
      </span>
      <span className="truncate text-sm" title={last && last.at ? `${last.label} · ${date(last.at)}` : undefined}>
        {last ? last.label : "Pas commencé"}
      </span>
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
