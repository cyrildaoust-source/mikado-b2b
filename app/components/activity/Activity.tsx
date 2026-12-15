import type { Halt, JourneyStep, Signal } from "../../domain/activity";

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
  if (!d) return <span className="muted">jamais</span>;
  const at = new Date(d);
  const today = dayKey(now),
    yesterday = dayKey(new Date(now.getTime() - DAY));
  const k = dayKey(at);
  if (k === today) return `aujourd'hui à ${hour(at)}`;
  if (k === yesterday) return `hier à ${hour(at)}`;
  const days = Math.floor((now.getTime() - at.getTime()) / DAY);
  return (
    <span title={`${date(at)} à ${hour(at)}`}>
      {days < 31 ? `il y a ${days} ${days < 2 ? "jour" : "jours"}` : date(at)}
    </span>
  );
}

/** Une pastille par étape du parcours : pleine si franchie. */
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
      aria-label={`${reached} ${reached < 2 ? "étape" : "étapes"} sur ${steps.length}`}
    >
      {steps.map((s, i) => (
        <span
          key={s.key}
          title={s.at ? `${s.label} · ${date(s.at)}` : s.label}
          className={
            i < reached ? "is-done" : s.at ? "is-skipped" : undefined
          }
        />
      ))}
    </span>
  );
}

/** « Pas encore : PDF figé · 6 jours après Produit ajouté ». */
export function StepHalt({ halt }: { halt: Halt }) {
  if (!halt.next)
    return <small className="activity-halt is-done">Parcours complet</small>;
  return (
    <small className="activity-halt">
      Pas encore : <strong>{halt.next.label}</strong>
      {halt.last && halt.days !== null && (
        <>
          {" "}
          · {halt.days === 0 ? "aujourd'hui" : `depuis ${halt.days} j`}
        </>
      )}
    </small>
  );
}

const TONE = {
  warn: "warning",
  error: "critical",
  info: "info",
} as const satisfies Record<Signal["tone"], string>;

export function SignalBadges({ signals }: { signals: Signal[] }) {
  if (!signals.length) return <span className="muted">—</span>;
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
