import { useCatalogueLinks } from "../catalog/QuoteDestination";
import { StatusBadge } from "~/components/StatusBadge";
import { ChevronDown } from "lucide-react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "../ui/collapsible";
import { INTL, type Lang } from "../../i18n/core";
import { customerQuotesHref } from "../../domain/relations";
import { tidy } from "../../domain/typography";
import { useState } from "react";
import { Swatch } from "./Swatch";
import { Progress as ProgressBar } from "../ui/Progress";
import { Link, useLocation } from "react-router";
import { ListActions } from "../VoirPlus";
import { Disclosure } from "../Disclosure";
import { ProjectPreview } from "../ProjectPreview";
import { ActivityFeed, type Feed } from "../account/ActivityFeed";
import { money } from "../../domain/format";
import { REFERRAL_MONTHS, REFERRAL_RATE } from "../../domain/referral";
import { PROJECT_STEP_LABEL } from "../../domain/order-status";
import { todos, type Todo } from "./todos";
import {
  afterOrder,
  DASHBOARD_QUOTE_LIMIT,
  FOLLOW_UP_DAYS,
  WELCOME_DAYS,
  WINDOW_MONTHS,
  percent,
  type ClassStatus,
} from "../../domain/dashboard";
import type {
  Dashboard,
  DashboardQuote,
} from "../../services/dashboard.server";
import { useT } from "../../i18n/react";
import { Input } from "~/components/ui/input";
import { Button } from "~/components/ui/button";

const ORDER_LIMIT = 12;
const TZ = "Europe/Brussels";
const day = (lang: Lang, iso: string) =>
  new Date(iso).toLocaleDateString(INTL[lang], {
    day: "numeric",
    month: "short",
    timeZone: TZ,
  });
// Paliers de statut en euros ronds : « Chêne à 20 000 € ».
const euros = (lang: Lang, cents: number) =>
  new Intl.NumberFormat(INTL[lang], {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: 0,
  }).format(cents / 100);

/** Texte d'une ligne « À faire ». */
function TodoText({ todo }: { todo: Todo }) {
  const { t } = useT();
  const { q, days = 0 } = todo;
  switch (todo.kind) {
    case "check":
      return <>{t("Commande à vérifier par Mikado Pro")}</>;
    case "countersign":
      return <>{t("Accepté par le client : à contresigner")}</>;
    case "feedback":
      return <>{t("Choix et remarques du client : figez une nouvelle version")}</>;
    case "expired":
      return <>{t("Validité dépassée : figez une nouvelle version")}</>;
    case "expiring":
      return days === 0 ? (
        <>{t("Dernier jour de validité")}</>
      ) : days > 1 ? (
        <>{t("Fin de validité dans {n} jours", { n: days })}</>
      ) : (
        <>{t("Fin de validité demain")}</>
      );
    case "follow-up":
      return <>{t("{n} jours sans réponse", { n: days })}</>;
    case "send":
      return q.revision ? (
        <>{t("PDF prêt · R{n}", { n: q.revision })}</>
      ) : (
        <>{t("PDF prêt")}</>
      );
    case "complete":
      return null;
  }
}

function LeadText({ q }: { q: DashboardQuote }) {
  const { t } = useT();
  if (!q.leadProducts)
    return <span className="muted">{t("Pas de produit du catalogue")}</span>;
  if (!q.lead) return <span className="muted">{t("Délai non renseigné")}</span>;
  return (
    <>
      {q.lead === "sur demande" ? t("Délai sur demande") : q.lead}
      {q.leadMissing > 0 && (
        <small>
          {q.leadMissing > 1
            ? t("{n} produits sans délai", { n: q.leadMissing })
            : t("{n} produit sans délai", { n: q.leadMissing })}
        </small>
      )}
    </>
  );
}

function Who({ q, admin }: { q: DashboardQuote; admin: boolean }) {
  const { t } = useT();
  return (
    <>
      {q.customer ? <Link to={customerQuotesHref(q.customer)}>{q.customer}</Link> : t("Client à choisir")}
      {admin && q.owner && q.ownerId && <small><Link to={`/app/activite/${q.ownerId}`}>{q.owner}</Link></small>}
    </>
  );
}

function Progress({ q, admin }: { q: DashboardQuote; admin: boolean }) {
  const { t, tx } = useT();
  const p = q.progress;
  if (!p) return <span className="muted">{t("Dès la contresignature")}</span>;
  const tone =
    p.step === "delivered" || p.step === "arrived"
      ? "success"
      : p.step === "todo"
        ? "warning"
        : undefined;
  return (
    <>
      <StatusBadge tone={tone}>{t(PROJECT_STEP_LABEL[p.step])}</StatusBadge>
      {p.total > 0 && p.step !== "delivered" && (
        <small>
          {(p.total > 1 ? tx("{ordered}/{total} commandées · {arrived}/{total2} arrivées", { ordered: p.ordered, total: p.total, arrived: p.arrived, total2: p.total }) : tx("{ordered}/{total} commandée · {arrived}/{total2} arrivée", { ordered: p.ordered, total: p.total, arrived: p.arrived, total2: p.total }))}
        </small>
      )}
      {admin && (
        <small>
          <Link to={`/app/commandes?projet=${q.id}`}>{t("Suivre les marques")}</Link>
        </small>
      )}
    </>
  );
}

function Project({ q }: { q: DashboardQuote }) {
  const { t } = useT();
  return (
    <>
      <Link className="project-open" to={`/app/quotes/${q.id}`}>
        <ProjectPreview images={q.images} /><strong>{tidy(q.title)}</strong>
      </Link>
      <small>
        {q.number}
        {q.editing && t(" · nouvelle version en cours")}
      </small>
    </>
  );
}

const longDate = (lang: Lang, iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString(INTL[lang], {
    day: "numeric",
    month: "long",
    year: "numeric",
  });

/** Garantie de 12 mois et bonus de bienvenue, une ligne chacun. */
function TierPromise({ tier }: { tier: ClassStatus }) {
  const { t, lang } = useT();
  const { current, guarantee } = tier;
  return (
    <>
      {current && guarantee ? (
        <p className={guarantee.soon ? "dash-status-note dash-status-soon" : "dash-status-note"}>
          {t("Remise garantie jusqu'au {v1}.", { v1: longDate(lang, guarantee.until) })}
          {guarantee.soon &&
            " " + t("Encore {v1} HTVA d’ici là pour la garder.", { v1: money(guarantee.keep) })}
        </p>
      ) : current && tier.earned ? (
        <p className="dash-status-note">{t("Statut acquis {months} mois.", { months: WINDOW_MONTHS })}</p>
      ) : null}
      {tier.welcome === "counted" ? (
        <p className="dash-status-note">{t("Votre premier devis accepté a compté double.")}</p>
      ) : tier.welcome === "open" ? (
        <p className="dash-status-welcome">
          {tier.welcomeUntil
            ? t("×2 sur votre premier devis accepté avant le {v1}.", { v1: longDate(lang, tier.welcomeUntil) })
            : t("×2 sur votre premier devis accepté dans les {days} jours.", { days: WELCOME_DAYS })}
        </p>
      ) : null}
    </>
  );
}

function OrderSimulation({ tier }: { tier: ClassStatus }) {
  const { t, tx } = useT();
  const [euros, setEuros] = useState("");
  const cents = Math.round(Number(euros.replace(",", ".")) * 100) || 0;
  const r = cents > 0 ? afterOrder(tier, cents) : null;
  return (
    <div className="dash-simulation">
      <label>
        {t("Simuler une commande HTVA (€)")}
        <Input
          inputMode="decimal"
          value={euros}
          placeholder={t("Ex. 5000")}
          onChange={(e) => setEuros(e.currentTarget.value)}
        />
      </label>
      {r && (
        <p role="status">
          {tx("Elle compterait pour {v1}{v2}, soit {v3} sur {months} mois. {v4}", { months: WINDOW_MONTHS, v1: money(r.counted), v2: tier.welcome === "open" ? t(" (bonus de bienvenue)") : "", v3: money(r.volume), v4: r.reaches
            ? t("Statut {name} atteint, {v2} de remise.", { name: r.reaches.name, v2: percent(r.reaches.discountPercent) })
            : tier.next
              ? t("Encore {v1} pour le statut {name}.", { v1: money(r.remaining), name: tier.next.name })
              : "" })}
        </p>
      )}
    </div>
  );
}

/**
 * Statut en une ligne (constat 12) : « Lin · 10 % · Chêne à 20 000 € ». Le
 * détail et le simulateur s'ouvrent dessous, au clic.
 */
function TierCard({ tier }: { tier: ClassStatus }) {
  const { t, tx, lang } = useT();
  const { current, next } = tier;
  return (
    <Collapsible className="dash-status">
      <CollapsibleTrigger className="group/status w-full justify-start bg-transparent text-left whitespace-normal shadow-none hover:bg-transparent">
        {current && <Swatch name={current.name} small />}
        <span className="dash-status-line">
          {current ? (
            <>
              <strong>{current.name}</strong> · {percent(current.discountPercent)}
            </>
          ) : (
            t("Pas encore de statut")
          )}
          {next
            ? " · " + t("{name} à {v1}", { name: next.name, v1: euros(lang, next.thresholdCentsExclVat) })
            : " · " + t("remise la plus haute")}
          {tier.welcome === "open" && <span className="dash-status-bonus"> · ×2</span>}
        </span>
        <ChevronDown className="ml-auto size-4 shrink-0 transition-transform group-data-[state=open]/status:rotate-180" aria-hidden="true" />
      </CollapsibleTrigger>
      <CollapsibleContent forceMount className="dash-status-panel data-[state=closed]:hidden">
        {next ? (
          <>
            <ProgressBar
              className="dash-tier-bar"
              aria-label={t("Avancement vers le statut {name}", { name: next.name })}
              value={Math.round(tier.progress * 100)}
            />
            <p className="dash-status-note">
              {tx("Encore {v1} HTVA. Vous êtes à {v2} sur {months} mois.", { months: WINDOW_MONTHS, v1: money(tier.remaining), v2: money(tier.volume) })}
            </p>
            <TierPromise tier={tier} />
            <OrderSimulation tier={tier} />
          </>
        ) : (
          <>
            <p className="dash-status-note">
              {tx("{v1} HTVA sur les {months} derniers mois.", { months: WINDOW_MONTHS, v1: money(tier.volume) })}
            </p>
            <TierPromise tier={tier} />
          </>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}

export function DashboardView({
  data,
  name,
  tier,
  admin,
  demo,
  error,
  canQuote = true,
  firmMissing = [],
  practice = null,
  house = false,
  feed = null,
}: {
  firmMissing?: string[];
  practice?: "pending" | "thanks" | null;
  feed?: Feed | null;
  house?: boolean;
  data: Dashboard;
  name: string;
  tier?: ClassStatus | null;
  admin: boolean;
  demo: boolean;
  error?: string;
  canQuote?: boolean;
}) {
  const { t: tt, tx, list, lang } = useT();
  const { quotes, counts } = data;
  // Commandes en cours : ce que Mes devis ne montre pas (arrivée, suivi des
  // marques). Un accord à contresigner est dans « À faire ».
  const ordered = quotes
    .filter(
      (q) =>
        q.stage === "ordered" ||
        q.progress ||
        (q.stage === "accepted" && q.decision?.status !== "accepted"),
    )
    .slice(0, ORDER_LIMIT);
  const { items: todo, more, toSign } = todos(quotes);
  const [allTasks, setAllTasks] = useState(false);
  const { hash } = useLocation();
  // Les actions urgentes restent visibles même quand il y en a plus de trois.
  const limit = Math.max(3, todo.filter((item) => item.rank <= 2).length);
  const accepted = counts.accepted + counts.ordered;
  const openCount = counts.draft + counts.ready;

  const inProgress = quotes.reduce((sum, q) =>
    q.stage === "draft" || q.stage === "ready" || q.stage === "sent" ? sum + q.total : sum, 0);

  const totalCount = openCount + counts.sent + accepted;
  const share = (n: number) => totalCount ? 100 * n / totalCount : 0;
  const todayIso = new Date().toISOString().slice(0, 10);

  const late = ordered.some((q) =>
    q.arrival && q.arrival.to < todayIso && q.delivery !== "Livrée" &&
    q.progress?.step !== "arrived" && q.progress?.step !== "delivered",
  );

  const today = new Date()
    .toLocaleDateString(INTL[lang], {
      weekday: "long",
      day: "numeric",
      month: "long",
      timeZone: TZ,
    })
    .replace(/^./, (c) => c.toUpperCase());

  const keepQuote = useCatalogueLinks();
  return (
    <main className="workspace">
      <header className="dash-head">
        <div>
          <h1>
            {admin && !canQuote ? tt("Synthèse des projets") : name ? tt("Bonjour, {name}", { name }) : tt("Accueil")}
          </h1>
          <p className="dash-today">{today}</p>
        </div>
        {tier && <TierCard tier={tier} />}
        {demo && <span className="demo-ribbon">{tt("Démonstration · données et délais fictifs")}</span>}
        {admin && !canQuote && (
          <Link className="button primary" to="/app/admin">
            {tt("Administration")}
          </Link>
        )}
      </header>
      {error && (
        <p role="alert" className="error">
          {tt(error)}
        </p>
      )}
      {firmMissing.length > 0 && (
        <p className="notice">
          {tx("Il manque {v1} pour vos PDF. {lien}", { v1: list(firmMissing), lien: <Link to="/app/cabinet">{tt("Compléter Mon bureau")}</Link> })}
        </p>
      )}
      {practice === "thanks" && (
        <p role="status" className="success">
          {tt("Merci. Vos réponses sont dans Mon compte, Ma pratique.")}
        </p>
      )}
      {practice === "pending" && (
        <p className="notice">
          {tx("Deux minutes sur votre pratique : {lien}", { lien: <Link to="/app/pratique?bienvenue=1">{tt("Répondre")}</Link> })}
        </p>
      )}
      {data.shopifyError && (
        <p className="notice">
          {tt("Shopify n’a pas répondu. Rechargez la page.")}
        </p>
      )}

      {!quotes.length ? (
        <div className="empty-state">
          <p>{tt("Aucun devis pour l’instant.")}</p>
          {canQuote && <Link to={keepQuote("/app/catalogue")}>{tt("Ouvrir le catalogue")}</Link>}
        </div>
      ) : (
        <>
          <nav className="portfolio" aria-label={tt("Vos devis par statut")}>
            <Link className="portfolio-value" to="/app/devis?status=ongoing">
              <svg viewBox="0 0 100 100" aria-hidden="true">
                <circle cx="50" cy="50" r="42" stroke="var(--line)" />
                <circle cx="50" cy="50" r="42" pathLength="100" stroke="var(--mikado)"
                  strokeDasharray={`${share(counts.sent)} 100`} />
                <circle cx="50" cy="50" r="42" pathLength="100" stroke="var(--ok)"
                  strokeDashoffset={-share(counts.sent)} strokeDasharray={`${share(accepted)} 100`} />
              </svg>
              <span>{tt("Devis en cours")} · {openCount + counts.sent}</span>
              <strong>{money(inProgress)}</strong>
              <small>{tt("HTVA")}</small>
            </Link>
            <div className="portfolio-stages">
              <Link to="/app/devis?status=open">
                <span>{tt("Devis ouverts")}</span>
                <strong>{openCount}</strong>
                <small>{tt("{v1} HTVA", { v1: money(inProgress - data.sentTotal) })}</small>
              </Link>
              <Link to="/app/devis?status=sent">
                <span>{tt("En attente du client")}</span>
                <strong>{counts.sent}</strong>
                <small>{tt("{v1} HTVA", { v1: money(data.sentTotal) })}</small>
              </Link>
              <Link to="/app/devis?status=accepted">
                <span>{tt("Acceptés")}</span>
                <strong>{accepted}</strong>
                <small>{tt("{v1} HTVA", { v1: money(data.orderedTotal) })}</small>
              </Link>
            </div>
          </nav>
          <div className="portfolio-actions">
            {data.followUps > 0 && (
              <Link className="dash-late" to="/app/devis?status=relance"
                title={tt("{FOLLOW_UP_DAYS} jours sans réponse", { FOLLOW_UP_DAYS })}>
                {tt("À relancer")} · {data.followUps}
              </Link>
            )}
            {counts.ready > 0 && (
              <Link to="/app/devis?status=ready">
                {counts.ready > 1
                  ? tt("{v1} prêts à envoyer", { v1: counts.ready })
                  : tt("{v1} prêt à envoyer", { v1: counts.ready })}
              </Link>
            )}
            {toSign > 0 && <Link to="/app/devis?status=accepted">{tt("{v1} à contresigner", { v1: toSign })}</Link>}
          </div>

          {todo.length > 0 && (
            <section className="dash-section" aria-labelledby="dash-todo">
              <div className="dash-section-head">
                <h2 id="dash-todo">{tt("À faire")}</h2>
                {more && <Link to="/app/devis">{tt("Tous les devis")}</Link>}
              </div>
              <ul className="dash-todo-list" id="dash-tasks">
                {todo.slice(0, allTasks ? todo.length : limit).map((x) => (
                  <li key={`${x.q.id}-${x.kind}`}>
                    <Link to={`/app/quotes/${x.q.id}`} className="dash-task">
                      <ProjectPreview images={x.q.images} />
                      <span className="task-copy">
                        <strong>{tidy(x.q.title)}</strong>
                        {x.q.customer && <small>{x.q.customer}</small>}
                        <TodoText todo={x} />
                      </span>
                      <time dateTime={x.date.slice(0, 10)}>{day(lang, x.date)}</time>
                      <span className="dash-todo-verb">{tt(x.verb)} <span aria-hidden="true">→</span></span>
                    </Link>
                  </li>
                ))}
              </ul>
              {todo.length > limit && (
                <ListActions shown={allTasks ? todo.length : limit} total={todo.length}>
                  <Button variant="secondary" type="button" aria-controls="dash-tasks" aria-expanded={allTasks}
                    onClick={() => setAllTasks(!allTasks)}>
                    {allTasks ? tt("Réduire") : tt("Voir plus")}
                  </Button>
                </ListActions>
              )}
            </section>
          )}

          {ordered.length > 0 && (
            <Disclosure className="overview-panel" id="dash-orders" title={tt("Commandes en cours")}
              aside={ordered.length} defaultOpen={late}>
              <ul className="record-list delivery-list">
                {ordered.map((q) => (
                  <li key={q.id}>
                    <div>
                      <Project q={q} />
                    </div>
                    <div>
                      <Who q={q} admin={admin} />
                    </div>
                    <div>
                      <StatusBadge
                        tone={
                          q.delivery === "Livrée"
                            ? "success"
                            : q.delivery === "Commande annulée"
                              ? "critical"
                              : undefined
                        }
                      >
                        {q.confirmed
                          ? q.delivery ? tt(q.delivery) : tt("Confirmée")
                          : q.stage === "ordered"
                            ? tt("Provisoire")
                            : q.decision?.direct
                              ? tt("Commandé directement")
                              : q.decision?.status === "invoiced"
                                ? tt("Facturé")
                                : tt("Contresigné")}
                      </StatusBadge>
                      <small>
                        {q.orderName}
                        {q.orderedAt && ` · ${day(lang, q.orderedAt)}`}
                      </small>
                    </div>
                    <div><span className="record-caption">{tt("Délai annoncé")}</span>
                      <LeadText q={q} />
                    </div>
                    <div><span className="record-caption">{tt("Arrivée chez Mikado")}</span>
                      {q.delivery === "Livrée" ||
                      q.progress?.step === "delivered" ? (
                        tt("Livrée")
                      ) : q.progress?.step === "arrived" ? (
                        tt("Arrivée")
                      ) : q.arrival ? (
                        <>
                          {day(lang, q.arrival.from) === day(lang, q.arrival.to)
                            ? tt("Vers le {v1}", { v1: day(lang, q.arrival.to) })
                            : tt("Du {v1} au {v2}", { v1: day(lang, q.arrival.from), v2: day(lang, q.arrival.to) })}
                          {q.arrival.to < todayIso ? (
                            <small className="dash-late">
                              {tt("date passée : à confirmer avec Mikado Pro")}
                            </small>
                          ) : (
                            q.leadMissing > 0 && (
                              <small>{tt("estimation partielle")}</small>
                            )
                          )}
                        </>
                      ) : q.confirmed ? (
                        <span className="muted">
                          {q.lead === "sur demande"
                            ? tt("Sur demande")
                            : tt("À confirmer")}
                        </span>
                      ) : (
                        <span className="muted">{tt("Dès la confirmation")}</span>
                      )}
                    </div>
                    <div><span className="record-caption">{tt("Suivi")}</span>
                      <Progress q={q} admin={admin} />
                    </div>
                    <div className="dash-num"><span className="record-caption">{tt("Total HTVA")}</span>
                      {money(q.total)}
                    </div>
                  </li>
                ))}
              </ul>
              <p className="dash-note">
                {tt("Délai du produit le plus lent, en jours ouvrés. Mikado Pro confirme la date.")}
              </p>
            </Disclosure>
          )}
        </>
      )}
      {data.truncated && (
        <p className="dash-note">
          {tt("Calculé sur les {n} derniers devis.", { n: DASHBOARD_QUOTE_LIMIT })}
        </p>
      )}
      {feed && (feed.total > 0 || feed.actor) && (
        <Disclosure className="overview-panel" id="activite" key={[feed.actor, feed.pages, hash].join("/")} title={tt("Ce qui se passe")}
          aside={feed.total} defaultOpen={Boolean(feed.actor) || feed.pages > 1 || hash === "#activite"}>
          <ActivityFeed feed={feed} admin={admin} />
        </Disclosure>
      )}
      {!admin && !demo && !house && (
        <Link to="/app/parrainage" className="ref-teaser">
          <span>
            <strong>{tt("Parrainez un confrère")}</strong>
            <span className="ref-teaser-sub">
              {tx("{REFERRAL_RATE} % de ses commandes pendant {REFERRAL_MONTHS} mois", { REFERRAL_RATE: REFERRAL_RATE, REFERRAL_MONTHS: REFERRAL_MONTHS })}
            </span>
          </span>
          <span className="ref-teaser-go" aria-hidden="true">
            →
          </span>
        </Link>
      )}
    </main>
  );
}
