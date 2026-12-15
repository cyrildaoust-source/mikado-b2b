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
  ConfirmButton,
  CopyButton,
  CreditLedger,
  FilleulRow,
  ReferralSections,
  date,
  useFormConfirm,
} from "../components/referral/ReferralParts";
import { langOfMatches, translate } from "../i18n/core";
import { useT } from "../i18n/react";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import { voirPlus } from "../lib/voir-plus";
import { VoirPlus } from "../components/VoirPlus";

export const meta = ({ matches }: { matches: { id?: string; data?: unknown }[] }) => [
  { title: pageTitle(translate(langOfMatches(matches), "Parrainage")) },
];

const origin = (request: Request) => new URL(request.url).origin;

/** Une architecte voit sa page ; Mikado Deco voit les demandes et tous les parrains,
 * ou la page d'une architecte avec ?compte=. */
export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  if (!c.user) throw redirect("/app");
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
  const { groups, ...data } = await referralAdmin(c.shop);
  // Parrains : 10 par tranche, « Voir plus » (14/12/2026) ; les sommes de la
  // page portent sur tous les parrains.
  const sum = (k: "earned" | "pending" | "open") => groups.reduce((n, g) => n + g[k], 0);
  return {
    kind: "admin" as const,
    ...data,
    totals: { earned: sum("earned"), pending: sum("pending"), open: sum("open") },
    groups: voirPlus(request.url, "parrains", 10).cut(groups, groups.length),
  };
}

export async function action({ request }: ActionFunctionArgs) {
  const c = await context(request);
  if (!c.user) throw redirect("/app");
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
          {/* Constat 27 : Mikado Deco voit le nom dans le titre, pas en surtitre. */}
          <h1>{data.who ? t("Parrainage de {name}", { name: data.who.name }) : t("Parrainage")}</h1>
          {data.who && (
            <p>
              <Link to="/app/parrainage">{t("Tous les parrains")}</Link>
            </p>
          )}
          <p>
            {tx("Vous touchez {REFERRAL_RATE}\u00a0% des commandes des bureaux que vous parrainez, pendant {REFERRAL_MONTHS} mois.", { REFERRAL_RATE: REFERRAL_RATE, REFERRAL_MONTHS: REFERRAL_MONTHS })}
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
  const statements = useFormConfirm();
  const totalEarned = data.totals.earned;
  const totalPending = data.totals.pending;
  return (
    <main className="workspace ref-page">
      <header className="list-header">
        <div>
          <h1>{t("Parrainage")}</h1>
          <p>
            {tx("Demandes d’accès par parrainage et commissions de {REFERRAL_RATE}\u00a0% ({REFERRAL_MONTHS} mois).", { REFERRAL_RATE: REFERRAL_RATE, REFERRAL_MONTHS: REFERRAL_MONTHS })}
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
                {t("Envoyez-lui ce lien, valable une fois pendant 7 jours :")}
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
          {t("Seulement les numéros déjà liés à un bureau. Les autres ouvrent l’accès seuls.")}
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
                  {/* Constat 1 : chaque geste qui écrit au demandeur ou efface sa demande se confirme. */}
                  <ConfirmButton
                    data={{ intent: "invite", id: String(r.id) }}
                    label={t("Créer l'accès")}
                    className="primary"
                    title={t("Créer l'accès de {name} ?", { name: r.name })}
                    confirmLabel={t("Créer l'accès")}
                  >
                    {t("Le lien du mot de passe part par e-mail à {email}.", { email: r.email })}
                  </ConfirmButton>
                  <ConfirmButton
                    data={{ intent: "dismiss", id: String(r.id), notify: "1" }}
                    label={t("Écarter et prévenir")}
                    className="text-button"
                    title={t("Écarter la demande de {name} ?", { name: r.name })}
                    confirmLabel={t("Écarter et prévenir")}
                    danger
                  >
                    {t("La demande quitte la liste et un e-mail part à {email} pour le prévenir.", { email: r.email })}
                  </ConfirmButton>
                  <ConfirmButton
                    data={{ intent: "dismiss", id: String(r.id), notify: "0" }}
                    label={t("Écarter sans message")}
                    className="text-button"
                    title={t("Écarter la demande de {name} ?", { name: r.name })}
                    confirmLabel={t("Écarter sans message")}
                    danger
                  >
                    {t("La demande quitte la liste. Aucun message ne part.")}
                  </ConfirmButton>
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
            {tx("{v1} acquis, pas encore relevés", { v1: money(data.totals.open) })}
          </span>
        </div>
        <p className="muted">
          {t("Un relevé ajoute au crédit de chaque parrain les commissions des factures payées jusqu’à la date choisie. Une commission n’entre que sur un relevé ; un avoir ultérieur passe en négatif sur le suivant. En cours d’année, l’outil déduit le crédit seul.")}
        </p>
        <Form
          method="post"
          className="ref-link-row"
          ref={statements.ref}
          onSubmit={statements.onSubmit}
        >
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
          <button disabled={busy}>{t("Établir les relevés")}</button>
          {statements.open && (
            <ConfirmDialog
              title={t("Établir les relevés ?")}
              confirmLabel={t("Établir les relevés")}
              busy={busy}
              onConfirm={statements.confirm}
              onClose={statements.close}
            >
              {t("Les relevés de tous les parrains sont figés. Aucun message ne part.")}
            </ConfirmDialog>
          )}
        </Form>
      </section>

      <section className="list-card" aria-labelledby="ref-groups-title">
        <div className="ref-section-head">
          <h2 id="ref-groups-title">{t("Parrains et filleuls")}</h2>
        </div>
        {data.groups.items.length ? (
          <div className="ref-groups">
            {data.groups.items.map((g) => (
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
              {t("Pas encore de parrainage.")}
            </p>
          </div>
        )}
        <VoirPlus page={data.groups} />
      </section>

      <section
        className="list-card ref-link-form"
        aria-labelledby="ref-link-title"
      >
        <div className="ref-section-head">
          <h2 id="ref-link-title">{t("Relier un compte existant")}</h2>
        </div>
        <p className="muted">
          {tx("Pour un bureau venu sans le lien. Les {REFERRAL_MONTHS} mois partent de l’ouverture du compte.", { REFERRAL_MONTHS: REFERRAL_MONTHS })}
        </p>
        <LinkForm architects={data.architects} busy={busy} result={result} />
      </section>
    </main>
  );
}
