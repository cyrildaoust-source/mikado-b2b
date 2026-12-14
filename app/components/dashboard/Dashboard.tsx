import { screenIntl } from "../../i18n/core";
import { tidy } from "../../domain/typography";
import { liste } from "../../lib/liste";
import { useState } from "react";
import { Form, Link, useNavigation } from "react-router";
import { ActivityFeed, type Feed } from "../account/ActivityFeed";
import { money } from "../../domain/format";
import { REFERRAL_MONTHS, REFERRAL_RATE } from "../../domain/referral";
import { PROJECT_STEP_LABEL } from "../../domain/orders";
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

// Accueil de l'outil pro : « Bonjour », les chiffres du moment, ce qu'il y a à
// faire, puis les devis en attente du client et les commandes en cours.

const TZ = "Europe/Brussels";
const day = (iso: string) =>
  new Date(iso).toLocaleDateString(screenIntl(), {
    day: "numeric",
    month: "short",
    timeZone: TZ,
  });
const fullDay = (iso: string) =>
  new Date(iso).toLocaleDateString(screenIntl(), {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: TZ,
  });
const ago = (n: number | null) =>
  n === null
    ? ""
    : n <= 0
      ? "aujourd'hui"
      : n === 1
        ? "hier"
        : `il y a ${n} jours`;
const plural = (n: number, one: string, many: string) =>
  `${n} ${n > 1 ? many : one}`;

type Todo = {
  q: DashboardQuote;
  text: string;
  tone: "warning" | "critical" | "info" | "success";
  rank: number;
};

/** Ce qu'il y a à faire, du plus urgent au moins urgent. */
function todos(quotes: DashboardQuote[]): Todo[] {
  const out: Todo[] = [];
  for (const q of quotes) {
    if (q.feedbackAt)
      out.push({
        q,
        rank: 0,
        tone: "info",
        text: `Le client a envoyé ses choix et remarques le ${day(q.feedbackAt)} : préparez une nouvelle version`,
      });
    if (q.stage === "check")
      out.push({
        q,
        rank: 0,
        tone: "critical",
        text: "Commande à vérifier par Mikado Pro",
      });
    if (q.stage === "sent" && q.validityLeft !== null && q.validityLeft < 0)
      out.push({
        q,
        rank: 1,
        tone: "critical",
        text: `Validité dépassée depuis le ${day(q.validity + "T12:00:00Z")}  : préparez une nouvelle version PDF, valable un mois`,
      });
    else if (
      q.stage === "sent" &&
      q.validityLeft !== null &&
      q.validityLeft <= 7
    )
      out.push({
        q,
        rank: 2,
        tone: "warning",
        text:
          q.validityLeft === 0
            ? "Dernier jour de validité"
            : `Valable encore ${plural(q.validityLeft, "jour", "jours")}`,
      });
    else if (q.stage === "sent" && (q.sentDays ?? 0) >= FOLLOW_UP_DAYS)
      out.push({
        q,
        rank: 3,
        tone: "warning",
        text: `Relancer le client : devis envoyé ${ago(q.sentDays)}`,
      });
    // Constat 34 : la tâche vient de la décision, pas du libellé ni du marquage
    // d'envoi. Contresigné ou facturé : plus rien à signer.
    if (
      q.stage === "accepted" &&
      q.decision?.status === "accepted" &&
      !q.decision.direct
    )
      out.push({
        q,
        rank: 0,
        tone: "success",
        text: `Accepté par le client : à contresigner, objectif le ${day(q.decision.deadline)}`,
      });
    else if (q.stage === "ready")
      out.push({
        q,
        rank: 4,
        tone: "info",
        text: `PDF prêt : envoyez la révision R${q.revision} au client`,
      });
  }
  return out.sort((a, b) => a.rank - b.rank).slice(0, 8);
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
          {plural(q.leadMissing, "produit sans délai", "produits sans délai")}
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

/** Garantie de 12 mois et premier devis de bienvenue, en une ou deux phrases. */
function TierPromise({ tier }: { tier: ClassStatus }) {
  const { t, tx } = useT();
  const { current, guarantee } = tier;
  return (
    <>
      {current && guarantee ? (
        <p
          className={
            guarantee.soon ? "dash-tier-note dash-tier-soon" : "dash-tier-note"
          }
        >
          {tx("Votre remise de {v1} est garantie jusqu'au {v2}. {v3}", { v1: percent(current.discount), v2: longDate(guarantee.until), v3: guarantee.soon
            ? t("Encore {v1} de marchandise au prix pro HTVA d'ici là pour la garder.", { v1: money(guarantee.keep) })
            : t("Un statut atteint reste acquis 12 mois.") })}
        </p>
      ) : current && tier.earned ? (
        <p className="dash-tier-note">
          {t("Un statut atteint reste acquis 12 mois, même si votre chiffre baisse ensuite.")}
        </p>
      ) : null}
      {tier.welcome === "counted" ? (
        <p className="dash-tier-note">
          {t("Votre premier devis accepté a compté double. Bienvenue chez Mikado Pro.")}
        </p>
      ) : tier.welcome === "open" ? (
        <p className="dash-welcome">
          <b className="dash-welcome-mark" aria-hidden="true">
            ×2
          </b>
          <span>
            <strong>
              {t("Bonus de bienvenue : votre premier devis accepté compte double")}
            </strong>
            <span>
              {tier.welcomeUntil
                ? t("S'il est accepté au plus tard le {v1}, son montant compte deux fois pour atteindre le palier suivant. Il compte à la commande confirmée, ou à la facture de Mikado Deco pour une commande sans boutique.", { v1: longDate(tier.welcomeUntil) })
                : t("S'il est accepté dans les 60 jours suivant votre inscription, son montant compte deux fois pour atteindre le palier suivant.")}
            </span>
          </span>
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
        {t("Simuler une commande au prix pro HTVA (€)")}
        <input
          inputMode="decimal"
          value={euros}
          placeholder={t("Ex. 5000")}
          onChange={(e) => setEuros(e.currentTarget.value)}
        />
      </label>
      {r && (
        <p role="status">
          {tx("Elle compterait pour {v1}{v2} : cumul de {v3} sur 12 mois. {v4} Exemple, pas un engagement.", { v1: money(r.counted), v2: tier.welcome === "open" ? t(" (bonus de bienvenue)") : "", v3: money(r.volume), v4: r.reaches
            ? t("Statut {name} atteint, {v2} de remise.", { name: r.reaches.name, v2: percent(r.reaches.discount) })
            : tier.next
              ? t("Encore {v1} pour le statut {name}.", { v1: money(r.remaining), name: tier.next.name })
              : "" })}
        </p>
      )}
    </div>
  );
}

function TierCard({ tier }: { tier: ClassStatus }) {
  const { t, tx } = useT();
  const { current, next } = tier;
  return (
    <section className="dash-tier" aria-label={t("Votre statut et votre remise")}>
      <div className="dash-tier-now">
        {current && <Swatch name={current.name} />}
        <div className="dash-tier-figures">
          <span className="dash-tier-label">
            {current ? t("Statut {name}", { name: current.name }) : t("Pas encore de statut")}
          </span>
          <strong>{current ? percent(current.discount) : "—"}</strong>
          <span className="dash-tier-sub">{t("de remise Mikado Pro")}</span>
        </div>
      </div>
      <div className="dash-tier-next">
        {next ? (
          <>
            <p className="dash-tier-goal">
              <Swatch name={next.name} small />
              <span>
                {tx("Prochain statut : {gras}, {v1} de remise", { gras: <strong>{next.name}</strong>, v1: percent(next.discount) })}
              </span>
            </p>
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
            <small>
              {tx("Encore {v1} de marchandise au prix pro HTVA. Vous en êtes à {v2} sur les 12 derniers mois.", { v1: money(tier.remaining), v2: money(tier.volume) })}
            </small>
            <TierPromise tier={tier} />
            <OrderSimulation tier={tier} />
          </>
        ) : (
          <>
            <p>{t("Vous êtes à la remise la plus haute.")}</p>
            <small>
              {tx("{v1} de marchandise au prix pro HTVA sur les 15 derniers mois. Merci pour votre confiance.", { v1: money(tier.volume) })}
            </small>
            <TierPromise tier={tier} />
          </>
        )}
      </div>
    </section>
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
  const { t: tt, tx, parts } = useT();
  const { quotes, counts } = data;
  // Un seul devis par clic : le bouton attend la réponse du serveur.
  const nav = useNavigation();
  const creating =
    nav.state !== "idle" &&
    nav.formMethod === "POST" &&
    !!nav.formAction?.startsWith("/app/devis");
  const sent = quotes
    .filter((q) => q.stage === "sent")
    .sort((a, b) => (a.sentAt || "").localeCompare(b.sentAt || ""));
  const ordered = quotes
    .filter(
      (q) => q.stage === "ordered" || q.stage === "accepted" || q.progress,
    )
    .slice(0, 12);
  const preparing = quotes
    .filter((q) => q.stage === "draft" || q.stage === "ready")
    .slice(0, 5);
  const todo = todos(quotes);
  const toSign = quotes.filter(
    (q) =>
      q.stage === "accepted" &&
      q.decision?.status === "accepted" &&
      !q.decision.direct,
  ).length;
  const todayIso = new Date().toISOString().slice(0, 10);
  const today = new Date().toLocaleDateString(screenIntl(), {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: TZ,
  });
  const summary = [
    counts.sent &&
      `${plural(counts.sent, "devis attend", "devis attendent")} la réponse ${counts.sent > 1 ? "des clients" : "du client"}`,
    data.followUps &&
      `${plural(data.followUps, "est à relancer", "sont à relancer")}`,
    toSign &&
      `${plural(toSign, "accord attend", "accords attendent")} votre contresignature`,
    counts.ordered &&
      `${plural(counts.ordered, "commande", "commandes")} en cours`,
  ].filter(Boolean);

  return (
    <main className="workspace dashboard">
      <header className="dash-head">
        <div>
          <p className="dash-date">{today}</p>
          <h1>
            {tx("Bonjour{v1}{v2}", { v1: name ? "," : "", v2: name && <span className="dash-name">{name}</span> })}
          </h1>
          <p className="dash-summary">
            {quotes.length
              ? summary.length
                ? summary.join(", ").replace(/^./, (c) => c.toUpperCase()) + "."
                : tt("Aucun devis n'attend de réponse pour le moment.")
              : tt("Bienvenue dans Mikado Pro.")}
          </p>
        </div>
        <div className="dash-actions">
          {canQuote ? (
            <>
              <Form method="post" action="/app/devis">
                <button className="primary" disabled={creating}>
                  {tt("Créer un devis")}
                </button>
              </Form>
              <Link className="button" to="/app/catalogue">
                {tt("Parcourir le catalogue")}
              </Link>
            </>
          ) : (
            <>
              <Link className="button primary" to="/app/commandes">
                {tt("Commandes par marque")}
              </Link>
              <Link className="button" to="/app/a-facturer">
                {tt("À facturer")}
              </Link>
            </>
          )}
        </div>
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
          {tx("Vos PDF portent le nom de votre bureau. Il manque {v1}. {lien}", { v1: liste(firmMissing), lien: <Link to="/app/cabinet">{tt("Compléter Mon bureau")}</Link> })}
        </p>
      )}
      {practice === "thanks" && (
        <p role="status" className="success">
          {tt("Merci pour vos réponses. Vous les retrouvez dans Mon compte, onglet Ma pratique.")}
        </p>
      )}
      {practice === "pending" && (
        <p className="notice firm-notice">
          {tx("Parlez-nous de votre pratique en deux minutes : vos projets, vos styles, vos marques. {lien}", { lien: <Link to="/app/pratique?bienvenue=1">{tt("Répondre")}</Link> })}
        </p>
      )}
      {tier && !admin && <TierCard tier={tier} />}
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
          {tt("Les délais et l'état des commandes n'ont pas pu être lus dans Shopify. Rechargez la page dans un instant.")}
        </p>
      )}

      {!quotes.length ? (
        <>
          <div className="list-card">
            <div className="empty-state">
              <h2>{tt("Votre premier projet commence ici")}</h2>
              <p>
                {tt("Choisissez des produits dans le catalogue, composez votre proposition par pièce et préparez son PDF. Vos devis et leurs statuts s'afficheront sur cette page.")}
              </p>
              <Form method="post" action="/app/devis">
                <button className="primary" disabled={creating}>
                  {tt("Créer un devis")}
                </button>
              </Form>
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
              <strong>{counts.draft}</strong>
              <small>
                {counts.ready
                  ? `+ ${plural(counts.ready, "prêt à envoyer", "prêts à envoyer")}`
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
                  ? tt("dont {v1}", { v1: plural(toSign, "à contresigner", "à contresigner") })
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

          {todo.length > 0 && (
            <section
              className="list-card dash-section"
              aria-labelledby="dash-todo"
            >
              <h2 id="dash-todo">{tt("À faire")}</h2>
              <ul className="dash-todo">
                {todo.map((t) => (
                  <li key={`${t.q.id}-${t.rank}`}>
                    <s-badge tone={t.tone}>
                      {t.tone === "success"
                        ? tt("À signer")
                        : t.tone === "info"
                          ? tt("À envoyer")
                          : t.tone === "critical"
                            ? tt("Urgent")
                            : tt("À suivre")}
                    </s-badge>
                    <Link to={`/app/quotes/${t.q.id}`}>
                      <strong>{tidy(t.q.title)}</strong>
                      <span>
                        {t.q.customer && `${t.q.customer} · `}
                        {t.text}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section
            className="list-card dash-section"
            aria-labelledby="dash-sent"
          >
            <div className="dash-section-head">
              <h2 id="dash-sent">{tt("En attente du client")}</h2>
              {counts.sent > 0 && (
                <Link to="/app/devis?status=sent">{tt("Voir les devis envoyés")}</Link>
              )}
            </div>
            {sent.length ? (
              <table className="dash-table">
                <thead>
                  <tr>
                    <th>{tt("Projet")}</th>
                    <th>{tt("Client")}</th>
                    <th>{tt("Envoyé")}</th>
                    <th>{tt("Valable jusqu'au")}</th>
                    <th>{tt("Délai le plus long")}</th>
                    <th>{tt("Total HTVA")}</th>
                  </tr>
                </thead>
                <tbody>
                  {sent.slice(0, 12).map((q) => (
                    <tr key={q.id}>
                      <td data-label="Projet">
                        <Project q={q} />
                      </td>
                      <td data-label="Client">
                        <Who q={q} admin={admin} />
                      </td>
                      <td data-label="Envoyé">
                        {q.sentAt ? day(q.sentAt) : "—"}
                        <small
                          className={
                            (q.sentDays ?? 0) >= FOLLOW_UP_DAYS
                              ? "dash-late"
                              : undefined
                          }
                        >
                          {ago(q.sentDays)}
                          {q.revision ? ` · R${q.revision}` : ""}
                        </small>
                      </td>
                      <td data-label="Valable jusqu'au">
                        {q.validity ? day(q.validity + "T12:00:00Z") : "—"}
                        {q.validityLeft !== null && q.validityLeft < 0 && (
                          <small className="dash-late">{tt("dépassée")}</small>
                        )}
                      </td>
                      <td data-label="Délai le plus long">
                        <LeadText q={q} />
                      </td>
                      <td data-label="Total HTVA" className="dash-num">
                        {money(q.total)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="dash-empty">
                {tt("Aucun devis envoyé en attente. Dans un devis, « Marquer comme envoyé » le fait apparaître ici, avec la date d'envoi.")}
              </p>
            )}
          </section>

          <section
            className="list-card dash-section"
            aria-labelledby="dash-orders"
          >
            <div className="dash-section-head">
              <h2 id="dash-orders">{tt("Devis acceptés et commandes")}</h2>
              {counts.accepted + counts.ordered > 0 && (
                <Link to="/app/devis?status=accepted">
                  {tt("Voir les devis acceptés")}
                </Link>
              )}
            </div>
            {ordered.length ? (
              <>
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
                        <td data-label="Projet">
                          <Project q={q} />
                        </td>
                        <td data-label="Client">
                          <Who q={q} admin={admin} />
                        </td>
                        <td data-label="Commande">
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
                              ? q.delivery || tt("Confirmée")
                              : q.stage === "ordered"
                                ? tt("Provisoire")
                                : q.decision?.direct
                                  ? tt("Commandé directement")
                                  : q.decision?.status === "accepted"
                                    ? tt("À contresigner")
                                    : q.decision?.status === "invoiced"
                                      ? tt("Facturé")
                                      : tt("Contresigné")}
                          </s-badge>
                          <small>
                            {q.orderName}
                            {q.orderedAt && ` · ${day(q.orderedAt)}`}
                          </small>
                        </td>
                        <td data-label="Délai annoncé">
                          <LeadText q={q} />
                        </td>
                        <td data-label="Arrivée chez Mikado">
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
                        <td data-label="Suivi">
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
                        <td data-label="Total HTVA" className="dash-num">
                          {money(q.total)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="dash-note">
                  {tt("Délai annoncé par la marque jusqu'à la boutique, pour le produit le plus long à arriver, compté en jours ouvrés depuis la commande. Une estimation, pas un engagement : Mikado Pro confirme la date de livraison.")}
                </p>
              </>
            ) : (
              <p className="dash-empty">
                {tt("Aucune commande pour le moment. Quand un client accepte, Mikado Pro crée la commande et elle apparaît ici avec son délai.")}
              </p>
            )}
          </section>

          <OpenIssuesSection issues={issues} />
          {supplier && <SupplierOrdersSection block={supplier} />}

          {preparing.length > 0 && (
            <section
              className="list-card dash-section"
              aria-labelledby="dash-prep"
            >
              <div className="dash-section-head">
                <h2 id="dash-prep">{tt("Devis ouverts")}</h2>
                <Link to="/app/devis">{tt("Tous les devis")}</Link>
              </div>
              <ul className="dash-recent">
                {preparing.map((q) => (
                  <li key={q.id}>
                    <Link to={`/app/quotes/${q.id}`}>
                      <strong>{tidy(q.title)}</strong>
                      <span>
                        {q.customer || tt("Client à choisir")}
                        {admin && q.owner && ` · ${q.owner}`}
                        {q.editing && tt(" · une révision est déjà chez le client")}
                      </span>
                    </Link>
                    <s-badge tone={q.stage === "ready" ? "success" : undefined}>
                      {parts(q.label)}
                    </s-badge>
                    <span className="dash-recent-meta">
                      {money(q.total)}
                      <small>{tx("modifié le {v1}", { v1: fullDay(q.updatedAt) })}</small>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {data.truncated && (
            <p className="dash-note">
              {tt("Le tableau de bord compte les 300 devis les plus récents.")}
            </p>
          )}
          {feed && <ActivityFeed feed={feed} admin={admin} />}
        </>
      )}
    </main>
  );
}
