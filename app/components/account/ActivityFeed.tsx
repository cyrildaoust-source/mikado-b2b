import { screenIntl } from "../../i18n/core";
import { Link } from "react-router";
import { FEED_ACTOR, byDay, type FeedActor, type FeedEvent } from "../../domain/account";
import type { loadFeed } from "../../services/account.server";
import { useT } from "../../i18n/react";

// Journal des devis du compte : envois, ouvertures, accords, commandes. Il
// quitte « Mon compte » pour l'accueil (Cyril, 09/12/2026) : « Mon compte »
// ne garde que les réglages du compte et du bureau.

export type Feed = Awaited<ReturnType<typeof loadFeed>>;

const TZ = "Europe/Brussels";
const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: TZ });
// Format relu à chaque appel : la langue de l'écran peut changer (13/12/2026).
const dayLong = {
  format: (d: Date) => new Intl.DateTimeFormat(screenIntl(), {
  timeZone: TZ,
  weekday: "long",
  day: "numeric",
  month: "long",
}).format(d),
};
// Format relu à chaque appel : la langue de l'écran peut changer (13/12/2026).
const hour = {
  format: (d: Date) => new Intl.DateTimeFormat(screenIntl(), {
  timeZone: TZ,
  hour: "2-digit",
  minute: "2-digit",
}).format(d),
};

function dayTitle(day: string) {
  const today = dayKey.format(new Date());
  const yesterday = dayKey.format(new Date(Date.now() - 86_400_000));
  if (day === today) return "Aujourd'hui";
  if (day === yesterday) return "Hier";
  const label = dayLong.format(new Date(`${day}T12:00:00Z`));
  return label.charAt(0).toUpperCase() + label.slice(1);
}

const ACTOR_LABEL = { client: "Client", vous: "Vous", mikado: "Mikado Pro" };

function FeedRow({ e, admin }: { e: FeedEvent; admin: boolean }) {
  const { t } = useT();
  const actor = FEED_ACTOR[e.kind];
  return (
    <li className={`feed-row feed-${actor}`}>
      <time dateTime={e.at}>{hour.format(new Date(e.at))}</time>
      <span className="feed-actor">
        {admin && actor === "vous" ? t("Architecte") : t(ACTOR_LABEL[actor])}
      </span>
      <p>
        <span>{e.text}</span>
        <Link to={`/app/quotes/${e.quoteId}`} prefetch="intent">
          {e.quote}
          {e.number && <small>{e.number}</small>}
        </Link>
      </p>
    </li>
  );
}

const query = (actor: FeedActor | null, page?: number) => {
  const q = new URLSearchParams();
  if (actor) q.set("qui", actor);
  if (page && page > 1) q.set("page", String(page));
  const s = q.toString();
  return s ? `?${s}` : "?";
};

/** « Ce qui se passe » : le journal filtré par acteur, jour par jour, paginé. */
export function ActivityFeed({ feed, admin }: { feed: Feed; admin: boolean }) {
  const { t, tx } = useT();
  const days = byDay(feed.events);
  return (
    <section
      className="list-card dash-section dash-feed"
      id="activite"
      aria-labelledby="feed-title"
    >
      <div className="dash-section-head">
        <h2 id="feed-title">{t("Ce qui se passe")}</h2>
      </div>
      {/* Constat 60 : période et volume nommés, journal paginé. */}
      <nav className="feed-filter" aria-label={t("Filtrer le journal")}>
        {([null, "client", "vous", "mikado"] as const).map((a) => (
          <Link
            key={a ?? "tout"}
            to={query(a)}
            aria-current={feed.actor === a ? "true" : undefined}
            preventScrollReset
          >
            {a === null
              ? t("Tout")
              : a === "vous" && admin
                ? t("Architecte")
                : t(ACTOR_LABEL[a])}
          </Link>
        ))}
      </nav>
      {feed.total > 0 && (
        <p className="muted feed-scope">
          {tx("{windowDays} derniers jours, {v1}{v2}. Les événements plus anciens restent dans chaque devis.", { windowDays: feed.windowDays, v1: feed.total === 1 ? t("1 événement") : t("{total} événements", { total: feed.total }), v2: feed.pages > 1 && t(" (page {page} sur {pages})", { page: feed.page, pages: feed.pages }) })}
        </p>
      )}
      {days.map((g) => (
        <div key={g.day} className="feed-day">
          <h3>{dayTitle(g.day)}</h3>
          <ol>
            {g.events.map((e, i) => (
              <FeedRow key={`${e.at}-${e.kind}-${i}`} e={e} admin={admin} />
            ))}
          </ol>
        </div>
      ))}
      {feed.pages > 1 && (
        <nav className="feed-pager" aria-label={t("Pages du journal")}>
          {feed.page > 1 ? (
            <Link to={query(feed.actor, feed.page - 1)} preventScrollReset>
              {t("Plus récents")}
            </Link>
          ) : (
            <span />
          )}
          {feed.page < feed.pages && (
            <Link to={query(feed.actor, feed.page + 1)} preventScrollReset>
              {t("Plus anciens")}
            </Link>
          )}
        </nav>
      )}
      {!days.length && (
        <p className="account-empty">
          {tx("Rien depuis {windowDays} jours. Les envois, ouvertures et acceptations de vos devis s'afficheront ici.", { windowDays: feed.windowDays })}
        </p>
      )}
    </section>
  );
}
