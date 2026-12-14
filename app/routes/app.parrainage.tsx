import { professionLabel } from "../domain/practice";
import { useState } from "react";
import {
  Form,
  Link,
  redirect,
  useActionData,
  useLoaderData,
  useNavigation,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import db from "../db.server";
import { context, requireAdmin } from "../services/context.server";
import { readForm } from "../services/form.server";
import { audit } from "../services/audit-log.server";
import {
  dismissRequest,
  inviteFromRequest,
  referralAdmin,
  referralForReferrer,
  referralOverview,
  ReferralRefused,
  createStatements,
  payOutCredit,
  setReferrer,
} from "../services/referral.server";
import { REFERRAL_MONTHS, REFERRAL_RATE } from "../domain/referral";
import { firstName } from "../domain/dashboard";
import { money } from "../domain/format";
import { pageTitle } from "../domain/brand";
import {
  CopyButton,
  CreditLedger,
  FilleulRow,
  ReferralSections,
  date,
} from "../components/referral/ReferralParts";
import { langOfMatches, translate } from "../i18n/core";
import { useT } from "../i18n/react";
import { ConfirmAction } from "../components/ui/ConfirmAction";

export const meta = ({ matches }: { matches: { id?: string; data?: unknown }[] }) => [
  { title: pageTitle(translate(langOfMatches(matches), "Parrainage")) },
];

const origin = (request: Request) => new URL(request.url).origin;

/** Une architecte voit sa page ; Mikado Deco voit les demandes et tous les parrains,
 * ou la page d'une architecte avec ?compte=. */
export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  if (c.embedded || !c.user) throw redirect("/app");
  const admin = c.user.role === "admin";
  // Le parrainage a sa propre entrée dans le menu, pour tous les comptes
  // architectes (Cyril, 09 et 10/12/2026).
  const asked = Number(new URL(request.url).searchParams.get("compte"));
  if (!admin || (Number.isInteger(asked) && asked > 0)) {
    const id = admin ? asked : c.user.id;
    const u = await db.user.findUnique({
      where: { id },
      select: { id: true, name: true, role: true },
    });
    if (!u || (admin && u.role === "admin"))
      throw new Response("Architecte introuvable", { status: 404 });
    const full = await referralOverview(c.shop, u.id);
    // Constat 41 : le navigateur du parrain ne reçoit que le résumé.
    const overview = admin ? full : referralForReferrer(full);
    if (!admin)
      await audit({
        kind: "referral.view",
        shop: c.shop,
        actor: c.actor,
        ref: u.id,
      });
    return {
      kind: "architect" as const,
      link: `${origin(request)}/parrainage/${overview.code}`,
      who: admin ? { id: u.id, name: u.name } : null,
      first: firstName(u.name),
      ...overview,
    };
  }
  return { kind: "admin" as const, ...(await referralAdmin(c.shop)) };
}

export async function action({ request }: ActionFunctionArgs) {
  const c = await context(request);
  if (c.embedded || !c.user) throw redirect("/app");
  requireAdmin(c);
  const form = await readForm(request);
  const intent = String(form.get("intent"));
  const id = Number(form.get("id"));
  try {
    if (intent === "invite") {
      const { user, token, mailed } = await inviteFromRequest(id);
      // Constat 89 : le lien part au demandeur ; il ne s'affiche ici que si
      // l'e-mail n'a pas pu partir.
      return mailed
        ? { ok: `Accès créé pour ${user.name}. Le lien du mot de passe lui est parti par e-mail.` }
        : {
            ok: `Accès créé pour ${user.name}, mais l'e-mail n'est pas parti.`,
            link: `${origin(request)}/invitation/${token}`,
          };
    }
    if (intent === "dismiss") {
      const { mailed } = await dismissRequest(id, form.get("notify") !== "0");
      return {
        ok: mailed ? "Demande écartée. Le demandeur en est prévenu par e-mail." : "Demande écartée, sans message au demandeur.",
      };
    }
    if (intent === "statements") {
      const until = String(form.get("until") || "");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(until))
        return { error: "Choisissez la date." };
      // Fin de journée à Bruxelles : tout ce qui est payé ce jour-là compte.
      const made = await createStatements(
        c.shop,
        new Date(Math.min(Date.parse(`${until}T22:59:59Z`), Date.now())),
        c.user.id,
      );
      return {
        ok: made.length
          ? `${made.length} relevé${made.length > 1 ? "s" : ""} établi${made.length > 1 ? "s" : ""} : ${made.map((m) => m.number).join(", ")}.`
          : "Aucune commission acquise à relever.",
      };
    }
    if (intent === "payout") {
      const paid = await payOutCredit(
        c.shop,
        id,
        c.user.id,
        String(form.get("how") || ""),
      );
      return { ok: `Versement de ${money(paid)} noté. Le crédit est à zéro.` };
    }
    if (intent === "link") {
      const user = Number(form.get("user"));
      const raw = String(form.get("referrer") || "");
      if (!Number.isSafeInteger(user) || user <= 0)
        return { linkError: "Choisissez le filleul." };
      try {
        const done = await setReferrer(user, raw ? Number(raw) : null);
        return {
          linkOk:
            done === "unchanged"
              ? raw
                ? "Ce compte a déjà ce parrain : rien n'a changé."
                : "Ce compte n'avait pas de parrain : rien n'a changé."
              : raw
                ? "Parrain enregistré."
                : "Parrain retiré.",
        };
      } catch (e) {
        // Le message reste à côté du formulaire, pas en haut de la page.
        if (e instanceof ReferralRefused) return { linkError: e.message };
        throw e;
      }
    }
  } catch (e) {
    if (e instanceof ReferralRefused) return { error: e.message };
    throw e;
  }
  return { error: "Action inconnue." };
}

/**
 * Relier un compte existant (Cyril, 03/12/2026) : le filleul ne figure pas
 * parmi les parrains possibles, le parrain actuel est déjà choisi, et le
 * résultat s'affiche à côté du formulaire.
 */
function LinkForm({
  architects,
  busy,
  result,
}: {
  architects: { id: number; name: string; referredById: number | null }[];
  busy: boolean;
  result: ReturnType<typeof useActionData<typeof action>>;
}) {
  const { t } = useT();
  const [user, setUser] = useState("");
  const [referrer, setReferrer] = useState("");
  const current = architects.find((a) => String(a.id) === user);
  const unchanged =
    !!current && String(current.referredById ?? "") === referrer;
  const name = (id: number | null) => architects.find((a) => a.id === id)?.name;
  return (
    <Form method="post" className="ref-link-form-body">
      <input type="hidden" name="intent" value="link" />
      <div className="ref-link-row">
        <label>
          {t("Filleul")}
          <select
            name="user"
            required
            value={user}
            onChange={(e) => {
              setUser(e.target.value);
              const a = architects.find((x) => String(x.id) === e.target.value);
              setReferrer(String(a?.referredById ?? ""));
            }}
          >
            <option value="" disabled>
              {t("Choisir…")}
            </option>
            {architects.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("Parrain")}
          <select
            name="referrer"
            value={referrer}
            disabled={!user}
            onChange={(e) => setReferrer(e.target.value)}
          >
            <option value="">{t("Aucun")}</option>
            {architects
              .filter((a) => String(a.id) !== user)
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
          </select>
        </label>
        <button disabled={busy || !user || unchanged}>{t("Enregistrer le parrain")}</button>
      </div>
      {current && (
        <p className="muted ref-link-now">
          {current.referredById
            ? t("Parrain actuel : {v1}.", { v1: name(current.referredById) ?? "compte retiré" })
            : t("Pas de parrain pour l'instant.")}
        </p>
      )}
      {result && "linkError" in result && (
        <p role="alert" className="error">
          {result.linkError}
        </p>
      )}
      {result && "linkOk" in result && (
        <p role="status" className="success">
          {result.linkOk}
        </p>
      )}
    </Form>
  );
}

export default function Referral() {
  const data = useLoaderData<typeof loader>();
  return data.kind === "admin" ? (
    <AdminView data={data} />
  ) : (
    <ArchitectView data={data} />
  );
}

type ArchitectData = Extract<
  ReturnType<typeof useLoaderData<typeof loader>>,
  { kind: "architect" }
>;

function ArchitectView({ data }: { data: ArchitectData }) {
  const { t, tx } = useT();
  const count = data.filleuls.length;
  return (
    <main className="workspace ref-page">
      <header className="list-header">
        <div>
          {data.who && (
            <p className="ref-eyebrow">
              {tx("{lien} · page de {name}", { lien: <Link to="/app/parrainage">{t("Parrainage")}</Link>, name: data.who.name })}
            </p>
          )}
          <h1>{t("Parrainage")}</h1>
          <p>
            {tx("Faites découvrir Mikado Pro aux bureaux avec qui vous travaillez. Vous touchez {REFERRAL_RATE}\u00a0% de leurs commandes pendant {REFERRAL_MONTHS} mois.", { REFERRAL_RATE: REFERRAL_RATE, REFERRAL_MONTHS: REFERRAL_MONTHS })}
          </p>
        </div>
      </header>

      <ReferralSections data={data} />
    </main>
  );
}

type AdminData = Extract<
  ReturnType<typeof useLoaderData<typeof loader>>,
  { kind: "admin" }
>;

function AdminView({ data }: { data: AdminData }) {
  const { t, tx } = useT();
  const result = useActionData<typeof action>();
  const busy = useNavigation().state !== "idle";
  const totalEarned = data.groups.reduce((n, g) => n + g.earned, 0);
  const totalPending = data.groups.reduce((n, g) => n + g.pending, 0);
  return (
    <main className="workspace ref-page">
      <header className="list-header">
        <div>
          <h1>{t("Parrainage")}</h1>
          <p>
            {tx("Les demandes d'accès laissées sur les liens des architectes, et les commissions de {REFERRAL_RATE}\u00a0% sur les commandes de leurs filleuls ({REFERRAL_MONTHS} mois).", { REFERRAL_RATE: REFERRAL_RATE, REFERRAL_MONTHS: REFERRAL_MONTHS })}
          </p>
        </div>
      </header>
      {result && "error" in result && (
        <p role="alert" className="error">
          {result.error}
        </p>
      )}
      {result && "ok" in result && (
        <div role="status" className="success">
          <p>{result.ok}</p>
          {"link" in result && result.link && (
            <>
              <p>
                {t("Envoyez-lui ce lien vous-même. Il sert une seule fois, pendant 7 jours, pour choisir son mot de passe :")}
              </p>
              <div className="invite-link">
                <input
                  readOnly
                  aria-label={t("Lien d'invitation")}
                  value={result.link}
                  onFocus={(e) => e.target.select()}
                />
                <CopyButton text={result.link} />
              </div>
            </>
          )}
        </div>
      )}

      <dl className="ref-admin-stats">
        <div className="ref-stat">
          <dt>{t("Demandes à traiter")}</dt>
          <dd>{data.requests.length}</dd>
        </div>
        <div className="ref-stat">
          <dt>{t("Commissions à venir")}</dt>
          <dd>{money(totalPending)}</dd>
        </div>
        <div className="ref-stat">
          <dt>{t("Commissions acquises")}</dt>
          <dd>{money(totalEarned)}</dd>
        </div>
      </dl>

      <section className="list-card" aria-labelledby="ref-req-title">
        <div className="ref-section-head">
          <h2 id="ref-req-title">{t("Demandes en attente")}</h2>
        </div>
        <p className="muted ref-req-lead">
          {t("Un numéro encore inconnu ouvre l'accès tout seul, même sans TVA active ou registre muet, et vous recevez un e-mail. Ici, seulement les numéros qui ont déjà un bureau.")}
        </p>
        {data.requests.length ? (
          <ul className="ref-requests">
            {data.requests.map((r) => (
              <li key={r.id} className="ref-request">
                <div className="ref-request-who">
                  <strong>
                    {r.name}
                    {r.firm ? ` · ${r.firm}` : ""}
                  </strong>
                  <span className="muted">
                    {tx("{lien}{v1} · le {v2}", { lien: <a href={`mailto:${r.email}`}>{r.email}</a>, v1: r.phone ? ` · ${r.phone}` : "", v2: date(r.createdAt) })}
                  </span>
                  <span className="ref-request-from">
                    {r.referrer
                      ? t("Parrain : {name}", { name: r.referrer.name })
                      : t("Inscription directe")}
                    {r.profession &&
                      ` · ${professionLabel(r.profession, r.professionOther)}`}
                  </span>
                  {r.vat && (
                    <span className="muted">{tx("TVA {vat}", { vat: r.vat })}</span>
                  )}
                  {r.web && <span className="muted">{r.web}</span>}
                  {r.note && (
                    <span className="ref-request-note">
                      {tx("En attente : {note}", { note: r.note })}
                    </span>
                  )}
                  {r.message && <p className="ref-request-msg">{r.message}</p>}
                </div>
                <div className="ref-request-actions">
                  <Form method="post">
                    <input type="hidden" name="id" value={r.id} />
                    <ConfirmAction
                      name="intent"
                      value="invite"
                      className="primary"
                      disabled={busy}
                      title={t("Créer l'accès de {name} ?", { name: r.name })}
                      description={t("Un e-mail part à {email} avec son lien d'accès.", { email: r.email })}
                      confirmLabel={t("Créer et envoyer")}
                    >
                      {t("Créer l'accès")}
                    </ConfirmAction>
                  </Form>
                  <Form method="post">
                    <input type="hidden" name="id" value={r.id} />
                    <ConfirmAction
                      name="intent"
                      value="dismiss"
                      className="text-button"
                      disabled={busy}
                      tone="danger"
                      title={t("Écarter la demande de {name} ?", { name: r.name })}
                      description={t("Un e-mail part à {email} pour l'en informer.", { email: r.email })}
                      confirmLabel={t("Écarter et envoyer")}
                    >
                      {t("Écarter et prévenir")}
                    </ConfirmAction>
                    <input type="hidden" name="notify" value="1" />
                  </Form>
                  <Form method="post">
                    <input type="hidden" name="id" value={r.id} />
                    <input type="hidden" name="notify" value="0" />
                    <button
                      name="intent"
                      value="dismiss"
                      className="text-button"
                      disabled={busy}
                    >
                      {t("Écarter sans message")}
                    </button>
                  </Form>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <div className="empty-state ref-empty">
            <p className="muted">{t("Aucune demande en attente.")}</p>
          </div>
        )}
      </section>

      <section
        className="list-card ref-statements"
        aria-labelledby="ref-make-title"
      >
        <div className="ref-section-head">
          <h2 id="ref-make-title">{t("Relevés")}</h2>
          <span className="muted">
            {tx("{v1} acquis, pas encore relevés", { v1: money(data.groups.reduce((n, g) => n + g.open, 0)) })}
          </span>
        </div>
        <p className="muted">
          {t("Un relevé reprend, pour chaque parrain, les commissions des factures payées jusqu'à la date choisie, et les ajoute à son crédit. Il est figé : une commission n'entre jamais sur deux relevés, et un avoir noté après coup revient en négatif sur le relevé suivant. À la facturation d'un devis du parrain, l'outil établit son relevé et déduit le crédit lui-même ; il n'y a rien à faire ici en cours d'année.")}
        </p>
        <Form method="post" className="ref-link-row">
          <input type="hidden" name="intent" value="statements" />
          <label>
            {t("Payé jusqu'au")}
            <input
              type="date"
              name="until"
              required
              defaultValue={new Date().toISOString().slice(0, 10)}
              max={new Date().toISOString().slice(0, 10)}
            />
          </label>
          <ConfirmAction
            disabled={busy}
            title={t("Établir les relevés ?")}
            description={(form) =>
              t("Les relevés de tous les parrains sont figés jusqu'au {date}. Une commission n'entre jamais sur deux relevés.", { date: String(form.get("until") || "") })
            }
            confirmLabel={t("Établir et figer")}
          >
            {t("Établir les relevés")}
          </ConfirmAction>
        </Form>
      </section>

      <section className="list-card" aria-labelledby="ref-groups-title">
        <div className="ref-section-head">
          <h2 id="ref-groups-title">{t("Parrains et filleuls")}</h2>
        </div>
        {data.groups.length ? (
          <div className="ref-groups">
            {data.groups.map((g) => (
              <div key={g.id} className="ref-group">
                <div className="ref-group-head">
                  <strong>{g.name}</strong>
                  <span className="muted">
                    {tx("{v1} acquis · {v2} à venir{v3}{v4}", { v1: money(g.earned), v2: money(g.pending), v3: g.open !== 0 ? t(" · {v1} à relever", { v1: money(g.open) }) : "", v4: g.credit.balance !== 0
                      ? t(" · crédit {v1}", { v1: money(g.credit.balance) })
                      : "" })}
                  </span>
                  <Link to={`?compte=${g.id}`} className="text-button">
                    {t("Voir sa page")}
                  </Link>
                </div>
                <ul className="ref-filleuls">
                  {g.filleuls.map((f) => (
                    <FilleulRow key={f.key} f={f} />
                  ))}
                </ul>
                {(g.statements.length > 0 || g.open !== 0) && (
                  <CreditLedger
                    statements={g.statements}
                    credit={g.credit}
                    open={g.open}
                    payout={g.id}
                  />
                )}
              </div>
            ))}
          </div>
        ) : (
          <div className="empty-state ref-empty">
            <p className="muted">
              {t("Pas encore de parrainage. Chaque architecte trouve son lien dans « Parrainage ».")}
            </p>
          </div>
        )}
      </section>

      <section
        className="list-card ref-link-form"
        aria-labelledby="ref-link-title"
      >
        <div className="ref-section-head">
          <h2 id="ref-link-title">{t("Relier un compte existant")}</h2>
        </div>
        <p className="muted">
          {tx("Pour un bureau arrivé par une architecte sans passer par son lien. La période de {REFERRAL_MONTHS} mois part de l'ouverture du compte.", { REFERRAL_MONTHS: REFERRAL_MONTHS })}
        </p>
        <LinkForm architects={data.architects} busy={busy} result={result} />
      </section>
    </main>
  );
}
