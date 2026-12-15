import { dateFiche } from "~/lib/dates";
import { Link } from "react-router";
import { JOURNAL_TONE, type JournalKind, type LinkState } from "../../domain/journal";
import { date, hour } from "./Activity";

const day = (d: Date) => d.toLocaleDateString("fr-CA", { timeZone: "Europe/Brussels" }); // AAAA-MM-JJ, clé de groupe

/**
 * Intertitre d'un jour du fil (relecture du 14/12/2026, constat 76, modèle
 * W6 Basecamp/Vercel) : « Aujourd'hui », « Hier », « 11 décembre »,
 * « 28 novembre 2025 » pour une autre année.
 */
export function dayTitle(raw: Date | string, now = new Date()) {
  const at = new Date(raw);
  const k = day(at);
  if (k === day(now)) return "Aujourd'hui";
  if (k === day(new Date(now.getTime() - 86_400_000))) return "Hier";
  return at.toLocaleDateString("fr-BE", {
    timeZone: "Europe/Brussels",
    day: "numeric",
    month: "long",
    ...(k.slice(0, 4) === day(now).slice(0, 4) ? {} : { year: "numeric" }),
  });
}

type Entry = {
  at: Date | string;
  kind: JournalKind;
  text: string;
  userId: number | null;
  quoteId: number | null;
};

/**
 * Horodatage d'une ligne (relecture 3, « atteindre 9 » C, W6 Vercel) : relatif
 * dans la journée (« il y a 5 min », « il y a 3 h »), l'heure les autres jours,
 * sous l'intertitre du jour. La date complète reste au survol.
 */
export function stamp(raw: Date | string, now = new Date()) {
  const at = new Date(raw);
  const ms = now.getTime() - at.getTime();
  if (day(at) !== day(now) || ms < 0) return hour(at);
  const min = Math.floor(ms / 60_000);
  if (min < 1) return "à l'instant";
  if (min < 60) return `il y a ${min} min`;
  return `il y a ${Math.floor(min / 60)} h`;
}

/** Fil d'activité : groupé par jour, un fait par ligne, l'heure à droite, le devis d'un clic. */
export function Journal({
  entries,
  empty,
  now: nowRaw,
}: {
  entries: Entry[];
  empty: string;
  /** Heure de lecture (loader), pour un horodatage relatif identique au serveur et au navigateur. */
  now?: Date | string;
}) {
  if (!entries.length) return <p className="dash-empty">{empty}</p>;
  const now = nowRaw ? new Date(nowRaw) : new Date();
  const groups: { key: string; title: string; items: Entry[] }[] = [];
  for (const e of entries) {
    const key = day(new Date(e.at));
    const last = groups.at(-1);
    if (last?.key === key) last.items.push(e);
    else groups.push({ key, title: dayTitle(e.at, now), items: [e] });
  }
  return (
    <div className="grid gap-5">
      {groups.map((g) => (
        <section key={g.key} aria-label={g.title} className="grid gap-1">
          <h3 className="text-xs font-medium tracking-wide text-muted-foreground">{g.title}</h3>
          <ol className="journal">
            {g.items.map((e, i) => (
              <li key={`${e.kind}-${e.quoteId}-${e.userId}-${i}`} className={`is-${JOURNAL_TONE[e.kind]}`}>
                <span className="journal-dot" aria-hidden="true" />
                <span className="journal-text">
                  {e.quoteId ? <Link to={`/app/quotes/${e.quoteId}`}>{amounts(e.text)}</Link> : amounts(e.text)}
                </span>
                <time
                  className="journal-at"
                  dateTime={new Date(e.at).toISOString()}
                  title={`${date(e.at)}, ${hour(e.at)}`}
                >
                  {stamp(e.at, now)}
                </time>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}

/** Lien client d'un devis : créé le, ouvert ou non, combien de fois. */
export function LinkCell({ link }: { link: (Omit<LinkState, "sentAt" | "lastViewedAt"> & { sentAt: Date | string; lastViewedAt: Date | string | null }) | null }) {
  if (!link) return <span className="muted">Pas de lien</span>;
  const sent = dateFiche(link.sentAt);
  if (link.revoked)
    return (
      <span className="link-cell">
        Lien retiré <small>créé le {sent}</small>
      </span>
    );
  return (
    <span className="link-cell">
      {link.views ? (
        <span title="Ouvertures du lien, lecteur non vérifié : un aperçu interne ou automatique n'est pas compté.">
          <s-badge tone="success">Lien ouvert {link.views} fois</s-badge>
        </span>
      ) : (
        <s-badge tone="warning">Jamais ouvert</s-badge>
      )}
      <small>
        Créé le {sent}
        {link.lastViewedAt && ` · dernière ouverture le ${dateFiche(link.lastViewedAt)}`}
      </small>
    </span>
  );
}

/** Une ligne sous le statut d'un devis, dans « Devis » : l'état du lien client. */
export function LinkLine({ link }: { link: { views: number; revoked: boolean; lastViewedAt: Date | string | null; sentAt: Date | string } | null }) {
  if (!link) return null;
  const d = (x: Date | string) => dateFiche(x);
  return (
    <small className={`link-line${!link.revoked && !link.views ? " is-waiting" : ""}`}>
      {link.revoked
        ? "Lien retiré"
        : link.views
          ? `Lien ouvert ${link.views} fois, dernière ouverture le ${d(link.lastViewedAt ?? link.sentAt)} · lecteur non vérifié`
          : `Lien créé le ${d(link.sentAt)} · jamais ouvert`}
    </small>
  );
}

/**
 * Montants du fil en chiffres de largeur fixe, comme partout ailleurs
 * (relecture 7, défaut 8) : « 1 008,00 € » garde son espace lisible.
 */
const AMOUNT = /(\d{1,3}(?:[\s\u202f\u00a0]\d{3})*,\d{2}[\s\u202f\u00a0]?€)/;
export function amounts(text: string) {
  const parts = text.split(AMOUNT);
  if (parts.length === 1) return text;
  return parts.map((part, i) =>
    i % 2 ? (
      <span key={i} className="whitespace-nowrap tabular-nums">
        {part}
      </span>
    ) : (
      part
    ),
  );
}
