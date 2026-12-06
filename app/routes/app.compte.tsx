import {
  Form,
  Link,
  redirect,
  useLoaderData,
  type LoaderFunctionArgs,
} from "react-router";
import db from "../db.server";
import { context, ownerScope } from "../services/context.server";
import { loadFeed } from "../services/account.server";
import { architectStatus } from "../services/classes.server";
import { getFirm } from "../services/firm.server";
import {
  referralForReferrer,
  referralOverview,
} from "../services/referral.server";
import { audit } from "../services/audit-log.server";
import {
  FEED_ACTOR,
  byDay,
  isFeedActor,
  type FeedActor,
  type FeedEvent,
} from "../domain/account";
import { percent } from "../domain/dashboard";
import { REFERRAL_MONTHS, REFERRAL_RATE } from "../domain/referral";
import { money } from "../domain/quote";
import { Swatch } from "../components/dashboard/Dashboard";
import { AccountTabs } from "../components/account/AccountTabs";
import { AccountHero } from "../components/account/AccountHero";
import { ReferralSections } from "../components/referral/ReferralParts";
import { firstName } from "../domain/dashboard";
import { pageTitle } from "../domain/brand";

// Mon compte (Cyril, 03/12/2026) : ce qu'il se passe sur les devis du compte,
// sa classe, son cabinet, son parrainage et les coordonnées de Mikado Deco.

export const meta = () => [{ title: pageTitle("Mon compte") }];

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  if (c.embedded || !c.user) throw redirect("/app");
  const architect = c.user.role !== "admin" ? c.user : null;
  const url = new URL(request.url);
  const tab: "parrainage" | "activite" =
    architect && url.searchParams.get("onglet") === "parrainage"
      ? "parrainage"
      : "activite";
  const [user, feed, tier, firm, referral] = await Promise.all([
    db.user.findUnique({
      where: { id: c.user.id },
      select: { createdAt: true },
    }),
    loadFeed(
      c.shop,
      ownerScope(c),
      new Date(),
      Number(url.searchParams.get("page")) || 1,
      isFeedActor(url.searchParams.get("qui"))
        ? (url.searchParams.get("qui") as FeedActor)
        : null,
    ),
    architect ? architectStatus(c.shop, architect.id) : null,
    architect ? getFirm(architect.id) : null,
    architect
      ? referralOverview(c.shop, architect.id).then(referralForReferrer)
      : null,
  ]);
  if (referral && tab === "parrainage")
    await audit({
      kind: "referral.view",
      shop: c.shop,
      actor: c.actor,
      ref: architect!.id,
    });
  return {
    name: c.user.name,
    since: user?.createdAt.toISOString() ?? null,
    admin: !architect,
    demo: c.demo,
    feed,
    tier,
    firm: firm && {
      name: firm.name,
      address: firm.address,
      vat: firm.vat,
      vatActive: firm.vatActive,
    },
    tab,
    referral: referral && {
      count: referral.filleuls.length,
      earned: referral.earned,
      pending: referral.pending,
      credit: referral.credit.balance + referral.open,
    },
    // Page complète du parrainage, dans l'onglet du même nom.
    referralFull: referral && {
      ...referral,
      link: `${url.origin}/parrainage/${referral.code}`,
      first: firstName(c.user.name),
    },
  };
}

const TZ = "Europe/Brussels";
const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: TZ });
const dayLong = new Intl.DateTimeFormat("fr-BE", {
  timeZone: TZ,
  weekday: "long",
  day: "numeric",
  month: "long",
});
const hour = new Intl.DateTimeFormat("fr-BE", {
  timeZone: TZ,
  hour: "2-digit",
  minute: "2-digit",
});

function dayTitle(day: string) {
  const today = dayKey.format(new Date());
  const yesterday = dayKey.format(new Date(Date.now() - 86_400_000));
  if (day === today) return "Aujourd'hui";
  if (day === yesterday) return "Hier";
  const label = dayLong.format(new Date(`${day}T12:00:00Z`));
  return label.charAt(0).toUpperCase() + label.slice(1);
}

const ACTOR_LABEL = { client: "Client", vous: "Vous", mikado: "Mikado Deco" };

function FeedRow({ e, admin }: { e: FeedEvent; admin: boolean }) {
  const actor = FEED_ACTOR[e.kind];
  return (
    <li className={`feed-row feed-${actor}`}>
      <time dateTime={e.at}>{hour.format(new Date(e.at))}</time>
      <span className="feed-actor">
        {admin && actor === "vous" ? "Architecte" : ACTOR_LABEL[actor]}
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

export default function Account() {
  const d = useLoaderData<typeof loader>();
  const days = byDay(d.feed.events);
  const current = d.tier?.current ?? null;
  const next = d.tier?.next ?? null;
  return (
    <main className="workspace account-page">
      <AccountHero
        name={d.name}
        admin={d.admin}
        since={d.demo ? null : d.since}
      />

      {!d.admin && <AccountTabs current={d.tab} />}

      {d.tab === "parrainage" && d.referralFull ? (
        <div className="account-referral ref-page">
          <p className="account-referral-lead">
            Faites découvrir Mikado Deco aux bureaux avec qui vous travaillez.
            Vous touchez {REFERRAL_RATE} % de leurs commandes pendant{" "}
            {REFERRAL_MONTHS} mois.
          </p>
          <ReferralSections data={d.referralFull} />
        </div>
      ) : (
        <div className="account-grid">
          <section className="account-feed" aria-labelledby="feed-title">
            <h2 id="feed-title">Ce qui se passe</h2>
            {/* Constat 60 : période et volume nommés, journal paginé. */}
            <nav className="feed-filter" aria-label="Filtrer le journal">
              {([null, "client", "vous", "mikado"] as const).map((a) => (
                <Link
                  key={a ?? "tout"}
                  to={a ? `?qui=${a}` : "?"}
                  aria-current={d.feed.actor === a ? "true" : undefined}
                  preventScrollReset
                >
                  {a === null
                    ? "Tout"
                    : a === "vous" && d.admin
                      ? "Architecte"
                      : ACTOR_LABEL[a]}
                </Link>
              ))}
            </nav>
            {d.feed.total > 0 && (
              <p className="muted feed-scope">
                {d.feed.windowDays} derniers jours,{" "}
                {d.feed.total === 1
                  ? "1 événement"
                  : `${d.feed.total} événements`}
                {d.feed.pages > 1 &&
                  ` (page ${d.feed.page} sur ${d.feed.pages})`}
                . Les événements plus anciens restent dans chaque devis.
              </p>
            )}
            {days.length
              ? days.map((g) => (
                  <div key={g.day} className="feed-day">
                    <h3>{dayTitle(g.day)}</h3>
                    <ol>
                      {g.events.map((e, i) => (
                        <FeedRow
                          key={`${e.at}-${e.kind}-${i}`}
                          e={e}
                          admin={d.admin}
                        />
                      ))}
                    </ol>
                  </div>
                ))
              : null}
            {d.feed.pages > 1 && (
              <nav className="feed-pager" aria-label="Pages du journal">
                {d.feed.page > 1 ? (
                  <Link
                    to={`?${d.feed.actor ? `qui=${d.feed.actor}&` : ""}page=${d.feed.page - 1}`}
                    preventScrollReset
                  >
                    Plus récents
                  </Link>
                ) : (
                  <span />
                )}
                {d.feed.page < d.feed.pages && (
                  <Link
                    to={`?${d.feed.actor ? `qui=${d.feed.actor}&` : ""}page=${d.feed.page + 1}`}
                    preventScrollReset
                  >
                    Plus anciens
                  </Link>
                )}
              </nav>
            )}
            {!days.length && (
              <p className="account-empty">
                Rien depuis 90 jours. Les envois, ouvertures et acceptations de
                vos devis s'afficheront ici.
              </p>
            )}
          </section>

          <aside className="account-side">
            {d.tier && (
              <section className="account-block account-class">
                <h2>Votre statut</h2>
                <div className="account-class-now">
                  {current && <Swatch name={current.name} small />}
                  <strong>
                    {current ? current.name : "Pas encore de statut"}
                  </strong>
                  {current && (
                    <span>{percent(current.discount)} de remise</span>
                  )}
                </div>
                {next ? (
                  <p>
                    Statut {next.name} ({percent(next.discount)}) dans{" "}
                    {money(d.tier.remaining)} de marchandise au prix pro HTVA.
                  </p>
                ) : (
                  <p>Vous êtes à la remise la plus haute.</p>
                )}
              </section>
            )}

            {d.firm && (
              <section className="account-block">
                <h2>Votre bureau</h2>
                {d.firm.name ? (
                  <p>
                    {d.firm.name}
                    <br />
                    {d.firm.address}
                    {d.firm.vat && (
                      <>
                        <br />
                        {d.firm.vatActive ? "TVA" : "N° d'entreprise"}{" "}
                        {d.firm.vat}
                      </>
                    )}
                  </p>
                ) : (
                  <p>
                    À compléter : vos devis porteront ce nom et cette adresse.
                  </p>
                )}
                <Link to="/app/cabinet">Voir le bureau et l’équipe</Link>
              </section>
            )}

            {d.referral && (
              <section className="account-block">
                <h2>Parrainage</h2>
                <p>
                  {d.referral.count
                    ? `${d.referral.count} confrère${d.referral.count > 1 ? "s" : ""} parrainé${d.referral.count > 1 ? "s" : ""}`
                    : "Aucun confrère parrainé pour l'instant."}
                </p>
                {/* Constat 44 : le disponible d'abord, jamais le cumul historique seul. */}
                <p>
                  Crédit disponible : {money(d.referral.credit)} HTVA
                  {d.referral.pending > 0 &&
                    ` · à venir : ${money(d.referral.pending)}`}
                  .
                  {d.referral.credit > 0 &&
                    " Déduit de votre prochaine facture Mikado Deco."}
                </p>
                <Link to="/app/compte?onglet=parrainage">
                  Voir le parrainage
                </Link>
              </section>
            )}

            <section className="account-block">
              <h2>Mikado Deco</h2>
              <p>
                Rue du Doyenné 75, 1180 Uccle
                <br />
                <a href="mailto:shop@mikadodeco.be">shop@mikadodeco.be</a>
                <br />
                <a
                  href="https://www.mikadodeco.be"
                  target="_blank"
                  rel="noreferrer"
                >
                  mikadodeco.be
                </a>
              </p>
              <a href="/conditions">Conditions d'utilisation</a>
            </section>

            {!d.demo && (
              <Form
                method="post"
                action="/deconnexion"
                className="account-logout"
              >
                <button>Se déconnecter</button>
                {/* Constat 45 : tablette perdue, session oubliée ailleurs. */}
                <button className="text-button" name="intent" value="all">
                  Déconnecter tous les appareils
                </button>
              </Form>
            )}
          </aside>
        </div>
      )}
    </main>
  );
}
