import { screenIntl } from "../../i18n/core";
import { tidy } from "../../domain/typography";
import { liste } from "../../lib/liste";
import { useState } from "react";
import { Form, Link, useNavigation } from "react-router";
import { ActivityFeed, type Feed } from "../account/ActivityFeed";
import { money } from "../../domain/format";
import { REFERRAL_MONTHS, REFERRAL_RATE } from "../../domain/referral";
import { PROJECT_STEP_LABEL } from "../../domain/orders";
import { todos, type Todo } from "./todos";
import {
  FOLLOW_UP_DAYS,
  afterOrder,
  percent,
  type ClassStatus,
} from "../../domain/dashboard";
import type {
  Dashboard,
  DashboardQuote,
} from "../../services/dashboard.server";
import type {
  ProjectPurchase,
  SupplierBlock,
} from "../../domain/supplier-orders";
import { SupplierOrdersSection } from "./SupplierOrders";
import { OpenIssuesSection, type OpenIssue } from "./OpenIssues";
import { useT } from "../../i18n/react";
import { LIBELLES } from "../../i18n/libelles";

// Accueil de l'outil pro : « Bonjour », le statut, les quatre compteurs qui
// mènent à Mes devis, la liste « À faire », puis les commandes en cours.

const TZ = "Europe/Brussels";
const day = (iso: string) =>
  new Date(iso).toLocaleDateString(screenIntl(), {
    day: "numeric",
    month: "short",
    timeZone: TZ,
  });
// Paliers de statut en euros ronds : « Chêne à 20 000 € ».
const euros = (cents: number) =>
  new Intl.NumberFormat(screenIntl(), {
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
      return <>{t("Choix et remarques du client : préparez une nouvelle version")}</>;
    case "expired":
      return <>{t("Validité dépassée : préparez une nouvelle version")}</>;
    case "expiring":
      return days === 0 ? (
        <>{t("Dernier jour de validité")}</>
      ) : days > 1 ? (
        <>{t("Fin de validité dans {n} jours", { n: days })}</>
      ) : (
        <>{t("Fin de validité demain")}</>
      );
    case "follow-up":
      return <>{t("Envoyé il y a {n} jours, sans réponse", { n: days })}</>;
    case "send":
      return q.revision ? (
        <>{t("PDF prêt : envoyez la version R{n}", { n: q.revision })}</>
      ) : (
        <>{t("PDF prêt : à envoyer au client")}</>
      );
    case "complete":
      return <>{t("Brouillon à compléter")}</>;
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
      {q.customer || t("Client à choisir")}
      {admin && q.owner && <small>{q.owner}</small>}
    </>
  );
}

/**
 * Commandes chez les marques : Mikado Deco coche chaque marque, l'architecte
 * voit où en est son projet (Cyril, 02/12/2026).
 */
function Progress({
  q,
  admin,
  purchase,
}: {
  q: DashboardQuote;
  admin: boolean;
  purchase?: ProjectPurchase;
}) {
  const { t, tx } = useT();
  const p = q.progress;
  // Repère pour l'équipe : des références du projet sont sur un bon commandé.
  const hint = admin && purchase && (
    <small>
      {tx("{found}/{of} réf. sur un bon fournisseur ({v1}){v2}", { found: purchase.found, of: purchase.of, v1: purchase.orders.join(", "), v2: purchase.received > 0 &&
        (purchase.received > 1 ? t(" · {received} reçues", { received: purchase.received }) : t(" · {received} reçue", { received: purchase.received })) })}
    </small>
  );
  if (!p)
    return (
      <>
        <span className="muted">{t("Dès la contresignature")}</span>
        {hint}
      </>
    );
  const tone =
    p.step === "delivered" || p.step === "arrived"
      ? "success"
      : p.step === "todo"
        ? "warning"
        : undefined;
  return (
    <>
      <s-badge tone={tone}>{PROJECT_STEP_LABEL[p.step]}</s-badge>
      {p.total > 0 && p.step !== "delivered" && (
        <small>
          {(p.total > 1 ? tx("{ordered}/{total} commandées · {arrived}/{total2} arrivées", { ordered: p.ordered, total: p.total, arrived: p.arrived, total2: p.total }) : tx("{ordered}/{total} commandée · {arrived}/{total2} arrivée", { ordered: p.ordered, total: p.total, arrived: p.arrived, total2: p.total }))}
        </small>
      )}
      {hint}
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
      <Link to={`/app/quotes/${q.id}`}>{tidy(q.title)}</Link>
      <small>
        {q.number}
        {q.editing && t(" · nouvelle version en cours")}
      </small>
    </>
  );
}

/** Statut de l'architecte : sa remise, et ce qui ouvre le suivant. */
const longDate = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString(screenIntl(), {
    day: "numeric",
    month: "long",
    year: "numeric",
  });

/** Garantie de 12 mois et bonus de bienvenue, une ligne chacun. */
function TierPromise({ tier }: { tier: ClassStatus }) {
  const { t } = useT();
  const { current, guarantee } = tier;
  return (
    <>
      {current && guarantee ? (
        <p className={guarantee.soon ? "dash-status-note dash-status-soon" : "dash-status-note"}>
          {t("Remise garantie jusqu'au {v1}.", { v1: longDate(guarantee.until) })}
          {guarantee.soon &&
            " " + t("Encore {v1} HTVA d’ici là pour la garder.", { v1: money(guarantee.keep) })}
        </p>
      ) : current && tier.earned ? (
        <p className="dash-status-note">{t("Statut acquis 12 mois.")}</p>
      ) : null}
      {tier.welcome === "counted" ? (
        <p className="dash-status-note">{t("Votre premier devis accepté a compté double.")}</p>
      ) : tier.welcome === "open" ? (
        <p className="dash-status-welcome">
          {tier.welcomeUntil
            ? t("×2 sur votre premier devis accepté avant le {v1}.", { v1: longDate(tier.welcomeUntil) })
            : t("×2 sur votre premier devis accepté dans les 60 jours.")}
        </p>
      ) : null}
    </>
  );
}

/**
 * Les classes portent des noms de matières (Cyril, 02/12/2026) : chaque
 * classe se montre comme un échantillon, comme en boutique. Un nom sans
 * matière connue garde un échantillon noir à son initiale.
 */
const MATERIALS = ["lin", "chene", "travertin", "laiton", "marbre"];
export function materialOf(name: string) {
  const n = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  return MATERIALS.find((m) => n.includes(m)) ?? null;
}
export function Swatch({ name, small }: { name: string; small?: boolean }) {
  const m = materialOf(name);
  return (
    <span
      className={`mat mat-${m ?? "autre"}${small ? " mat-small" : ""}`}
      aria-hidden="true"
    >
      {!m && name.trim().charAt(0).toUpperCase()}
    </span>
  );
}

/** Constat 15 : nouveau cumul après une commande, bonus compris. */
function OrderSimulation({ tier }: { tier: ClassStatus }) {
  const { t, tx } = useT();
  const [euros, setEuros] = useState("");
  const cents = Math.round(Number(euros.replace(",", ".")) * 100) || 0;
  const r = cents > 0 ? afterOrder(tier, cents) : null;
  return (
    <div className="dash-simulation">
      <label>
        {t("Simuler une commande HTVA (€)")}
        <input
          inputMode="decimal"
          value={euros}
          placeholder={t("Ex. 5000")}
          onChange={(e) => setEuros(e.currentTarget.value)}
        />
      </label>
      {r && (
        <p role="status">
          {tx("Elle compterait pour {v1}{v2}, soit {v3} sur 12 mois. {v4}", { v1: money(r.counted), v2: tier.welcome === "open" ? t(" (bonus de bienvenue)") : "", v3: money(r.volume), v4: r.reaches
            ? t("Statut {name} atteint, {v2} de remise.", { name: r.reaches.name, v2: percent(r.reaches.discount) })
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
  const { t, tx } = useT();
  const { current, next } = tier;
  return (
    <details className="dash-status">
      <summary>
        {current && <Swatch name={current.name} small />}
        <span className="dash-status-line">
          {current ? (
            <>
              <strong>{current.name}</strong> · {percent(current.discount)}
            </>
          ) : (
            t("Pas encore de statut")
          )}
          {next
            ? " · " + t("{name} à {v1}", { name: next.name, v1: euros(next.threshold) })
            : " · " + t("remise la plus haute")}
          {tier.welcome === "open" && <span className="dash-status-bonus"> · ×2</span>}
        </span>
      </summary>
      <div className="dash-status-panel">
        {next ? (
          <>
            <div
              className="dash-tier-bar"
              role="progressbar"
              aria-label={t("Avancement vers le statut {name}", { name: next.name })}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(tier.progress * 100)}
            >
              <span style={{ width: `${Math.max(2, tier.progress * 100)}%` }} />
            </div>
            <p className="dash-status-note">
              {tx("Encore {v1} HTVA. Vous êtes à {v2} sur 12 mois.", { v1: money(tier.remaining), v2: money(tier.volume) })}
            </p>
            <TierPromise tier={tier} />
            <OrderSimulation tier={tier} />
          </>
        ) : (
          <>
            <p className="dash-status-note">
              {tx("{v1} HTVA sur les 15 derniers mois.", { v1: money(tier.volume) })}
            </p>
            <TierPromise tier={tier} />
          </>
        )}
      </div>
    </details>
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
  supplier = null,
  issues = [],
}: {
  /** Problèmes à la livraison pas encore réglés (équipe seule, 14/12/2026). */
  issues?: OpenIssue[];
  /** Commandes fournisseurs lues dans Shopify (équipe seule, 13/12/2026). */
  supplier?: SupplierBlock | null;
  firmMissing?: string[];
  /** Questionnaire « Ma pratique » à remplir, ou merci au retour. */
  practice?: "pending" | "thanks" | null;
  /** Journal « Ce qui se passe », venu de « Mon compte » (Cyril, 09/12/2026). */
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
  const { t: tt, tx } = useT();
  const { quotes, counts } = data;
  // Un seul devis par clic : le bouton attend la réponse du serveur.
  const nav = useNavigation();
  const creating =
    nav.state !== "idle" &&
    nav.formMethod === "POST" &&
    !!nav.formAction?.startsWith("/app/devis");
  // Commandes en cours : ce que Mes devis ne montre pas (arrivée, suivi des
  // marques). Un accord à contresigner est dans « À faire ».
  const ordered = quotes
    .filter(
      (q) =>
        q.stage === "ordered" ||
        q.progress ||
        (q.stage === "accepted" && q.decision?.status !== "accepted"),
    )
    .slice(0, 12);
  const todo = todos(quotes);
  const toSign = todo.filter((x) => x.kind === "countersign").length;
  const todayIso = new Date().toISOString().slice(0, 10);
  // Constat 27 : la date sous « Bonjour », en casse de phrase, sans surtitre.
  const today = new Date()
    .toLocaleDateString(screenIntl(), {
      weekday: "long",
      day: "numeric",
      month: "long",
      timeZone: TZ,
    })
    .replace(/^./, (c) => c.toUpperCase());

  return (
    <main className="workspace dashboard">
      <header className="dash-head">
        <div>
          <h1>
            {tx("Bonjour{v1}{v2}", { v1: name ? "," : "", v2: name && <span className="dash-name">{name}</span> })}
          </h1>
          <p className="dash-today">{today}</p>
        </div>
        {/* Constat 12 : « Nouveau devis » reste dans la barre du haut, seul. */}
        {!canQuote && (
          <div className="dash-actions">
            <Link className="button primary" to="/app/commandes">
              {tt("Commandes par marque")}
            </Link>
            <Link className="button" to="/app/a-facturer">
              {tt("À facturer")}
            </Link>
          </div>
        )}
      </header>
      {demo && (
        <p className="demo-ribbon">{tt("Démonstration · données et délais fictifs")}</p>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {firmMissing.length > 0 && (
        <p className="notice firm-notice">
          {tx("Il manque {v1} pour vos PDF. {lien}", { v1: liste(firmMissing), lien: <Link to="/app/cabinet">{tt("Compléter Mon bureau")}</Link> })}
        </p>
      )}
      {practice === "thanks" && (
        <p role="status" className="success">
          {tt("Merci. Vos réponses sont dans Mon compte, Ma pratique.")}
        </p>
      )}
      {practice === "pending" && (
        <p className="notice firm-notice">
          {tx("Deux minutes sur votre pratique : {lien}", { lien: <Link to="/app/pratique?bienvenue=1">{tt("Répondre")}</Link> })}
        </p>
      )}
      {tier && <TierCard tier={tier} />}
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
      {data.shopifyError && (
        <p className="notice">
          {tt("Shopify n’a pas répondu. Rechargez la page.")}
        </p>
      )}

      {!quotes.length ? (
        <>
          <div className="list-card">
            <div className="empty-state">
              <p>{tt("Aucun devis pour l’instant.")}</p>
              {canQuote && (
                <Form method="post" action="/app/devis">
                  <button className="primary" disabled={creating}>
                    {tt(LIBELLES.nouveauDevis)}
                  </button>
                </Form>
              )}
            </div>
          </div>
          <OpenIssuesSection issues={issues} />
          {supplier && <SupplierOrdersSection block={supplier} />}
        </>
      ) : (
        <>
          <nav className="dash-stats" aria-label={tt("Vos devis par statut")}>
            <Link
              to={`/app/devis?status=${counts.ready ? "open" : "draft"}`}
              className="dash-stat"
            >
              <span>{tt("Devis ouverts")}</span>
              <strong>{counts.draft + counts.ready}</strong>
              <small>
                {counts.ready
                  ? counts.ready > 1
                    ? tt("dont {v1} prêts à envoyer", { v1: counts.ready })
                    : tt("dont {v1} prêt à envoyer", { v1: counts.ready })
                  : tt("brouillons et modifications")}
              </small>
            </Link>
            <Link to="/app/devis?status=sent" className="dash-stat">
              <span>{tt("En attente du client")}</span>
              <strong>{counts.sent}</strong>
              <small>
                {counts.sent
                  ? tt("{v1} HTVA", { v1: money(data.sentTotal) })
                  : tt("aucun devis envoyé")}
              </small>
            </Link>
            <Link to="/app/devis?status=accepted" className="dash-stat">
              <span>{tt("Acceptés")}</span>
              <strong>{counts.accepted + counts.ordered}</strong>
              <small>
                {toSign
                  ? tt("dont {v1} à contresigner", { v1: toSign })
                  : counts.accepted + counts.ordered
                    ? tt("{v1} HTVA", { v1: money(data.orderedTotal) })
                    : tt("aucun accord")}
              </small>
            </Link>
            <Link
              to="/app/devis?status=relance"
              className={`dash-stat${data.followUps ? " dash-stat-alert" : ""}`}
            >
              <span>{tt("À relancer")}</span>
              <strong>{data.followUps}</strong>
              <small>{tx("{FOLLOW_UP_DAYS} jours sans réponse", { FOLLOW_UP_DAYS: FOLLOW_UP_DAYS })}</small>
            </Link>
          </nav>

          <section className="list-card dash-section" aria-labelledby="dash-todo">
            <div className="dash-section-head">
              <h2 id="dash-todo">{tt("À faire")}</h2>
              {todo.length > 8 && <Link to="/app/devis">{tt("Tous les devis")}</Link>}
            </div>
            {todo.length ? (
              <ul className="dash-todo-list">
                {todo.slice(0, 8).map((x) => (
                  <li key={`${x.q.id}-${x.kind}`}>
                    <time dateTime={x.date.slice(0, 10)}>{day(x.date)}</time>
                    <span className="dash-todo-verb">{tt(x.verb)}</span>
                    <Link to={`/app/quotes/${x.q.id}`}>
                      <strong>{tidy(x.q.title)}</strong>
                      <span>
                        {x.q.customer && `${x.q.customer} · `}
                        <TodoText todo={x} />
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="dash-empty">{tt("Rien à faire.")}</p>
            )}
          </section>

          {ordered.length > 0 && (
            <section className="list-card dash-section" aria-labelledby="dash-orders">
              <div className="dash-section-head">
                <h2 id="dash-orders">{tt("Commandes en cours")}</h2>
              </div>
              <table className="dash-table">
                <thead>
                  <tr>
                    <th>{tt("Projet")}</th>
                    <th>{tt("Client")}</th>
                    <th>{tt("Commande")}</th>
                    <th>{tt("Délai annoncé")}</th>
                    <th>{tt("Arrivée chez Mikado")}</th>
                    <th>{tt("Suivi")}</th>
                    <th>{tt("Total HTVA")}</th>
                  </tr>
                </thead>
                <tbody>
                  {ordered.map((q) => (
                    <tr key={q.id}>
                      <td data-label={tt("Projet")}>
                        <Project q={q} />
                      </td>
                      <td data-label={tt("Client")}>
                        <Who q={q} admin={admin} />
                      </td>
                      <td data-label={tt("Commande")}>
                        <s-badge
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
                        </s-badge>
                        <small>
                          {q.orderName}
                          {q.orderedAt && ` · ${day(q.orderedAt)}`}
                        </small>
                      </td>
                      <td data-label={tt("Délai annoncé")}>
                        <LeadText q={q} />
                      </td>
                      <td data-label={tt("Arrivée chez Mikado")}>
                        {q.delivery === "Livrée" ||
                        q.progress?.step === "delivered" ? (
                          tt("Livrée")
                        ) : q.progress?.step === "arrived" ? (
                          tt("Arrivée")
                        ) : q.arrival ? (
                          <>
                            {day(q.arrival.from) === day(q.arrival.to)
                              ? tt("Vers le {v1}", { v1: day(q.arrival.to) })
                              : tt("Du {v1} au {v2}", { v1: day(q.arrival.from), v2: day(q.arrival.to) })}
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
                      </td>
                      <td data-label={tt("Suivi")}>
                        <Progress
                          q={q}
                          admin={admin}
                          purchase={
                            supplier?.state === "ok"
                              ? supplier.projects[q.id]
                              : undefined
                          }
                        />
                      </td>
                      <td data-label={tt("Total HTVA")} className="dash-num">
                        {money(q.total)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="dash-note">
                {tt("Délai du produit le plus lent, en jours ouvrés. Mikado Pro confirme la date.")}
              </p>
            </section>
          )}

          <OpenIssuesSection issues={issues} />
          {supplier && <SupplierOrdersSection block={supplier} />}

          {data.truncated && (
            <p className="dash-note">
              {tt("Calculé sur les 300 derniers devis.")}
            </p>
          )}
          {feed && <ActivityFeed feed={feed} admin={admin} />}
        </>
      )}
    </main>
  );
}
