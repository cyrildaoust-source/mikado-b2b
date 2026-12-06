import { Link } from "react-router";
import { JOURNAL_TONE, type JournalKind, type LinkState } from "../../domain/journal";
import { date, hour } from "./Activity";

const day = (d: Date) => d.toLocaleDateString("fr-BE", { timeZone: "Europe/Brussels" });

/** « aujourd'hui, 14:05 », « hier, 09:12 », sinon « 3 déc. 2026, 17:40 ». */
function when(raw: Date | string, now = new Date()) {
  const at = new Date(raw);
  const k = day(at);
  if (k === day(now)) return `aujourd'hui, ${hour(at)}`;
  if (k === day(new Date(now.getTime() - 86_400_000))) return `hier, ${hour(at)}`;
  return `${date(at)}, ${hour(at)}`;
}

type Entry = {
  at: Date | string;
  kind: JournalKind;
  text: string;
  userId: number | null;
  quoteId: number | null;
};

/** Fil d'activité : un fait par ligne, la date à droite, le devis d'un clic. */
export function Journal({ entries, empty }: { entries: Entry[]; empty: string }) {
  if (!entries.length) return <p className="dash-empty">{empty}</p>;
  return (
    <ol className="journal">
      {entries.map((e, i) => (
        <li key={`${e.kind}-${e.quoteId}-${e.userId}-${i}`} className={`is-${JOURNAL_TONE[e.kind]}`}>
          <span className="journal-dot" aria-hidden="true" />
          <span className="journal-text">
            {e.quoteId ? <Link to={`/app/quotes/${e.quoteId}`}>{e.text}</Link> : e.text}
          </span>
          <time className="journal-at" dateTime={new Date(e.at).toISOString()}>
            {when(e.at)}
          </time>
        </li>
      ))}
    </ol>
  );
}

/** Lien client d'un devis : créé le, ouvert ou non, combien de fois. */
export function LinkCell({ link }: { link: (Omit<LinkState, "sentAt" | "lastViewedAt"> & { sentAt: Date | string; lastViewedAt: Date | string | null }) | null }) {
  if (!link) return <span className="muted">Pas de lien</span>;
  const sent = new Date(link.sentAt).toLocaleDateString("fr-BE");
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
        {link.lastViewedAt && ` · dernière ouverture le ${new Date(link.lastViewedAt).toLocaleDateString("fr-BE")}`}
      </small>
    </span>
  );
}

/** Une ligne sous le statut d'un devis, dans « Devis » : l'état du lien client. */
export function LinkLine({ link }: { link: { views: number; revoked: boolean; lastViewedAt: Date | string | null; sentAt: Date | string } | null }) {
  if (!link) return null;
  const d = (x: Date | string) => new Date(x).toLocaleDateString("fr-BE");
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
