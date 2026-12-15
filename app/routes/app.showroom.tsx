import { EmptyState } from "~/components/ui/empty";
import { Calendar as CalendarIcon } from "lucide-react";
import { DateInput } from "~/components/ui/date-input";
import { tidy } from "../domain/typography";
import {
  Form,
  Link,
  data,
  redirect,
  useActionData,
  useLoaderData,
  useNavigation,
  useSearchParams,
  useSubmit,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import { ConfirmAction } from "../components/ui/ConfirmAction";
import db from "../db.server";
import { canCreateQuotes, context, ownerScope, ownerWhere } from "../services/context.server";
import { pageTitle } from "../domain/brand";
import { sized } from "../components/catalog/image";
import {
  SHOWROOM_ENABLED,
  canCancelVisit,
  canMoveVisit,
  isVisitStatus,
  longDay,
  MOMENT_LABELS,
  parseMoment,
  readVisitItems,
  VISIT_LABELS,
  visitNumber,
  type VisitItem,
  type VisitStatus,
} from "../domain/showroom";
import {
  cancelOwnVisit,
  listVisits,
  moveVisit,
  requestVisit,
  visitItemsOf,
} from "../services/showroom.server";
import { langOfMatches, translate } from "../i18n/core";
import { useT } from "../i18n/react";
import { Input } from "~/components/ui/input";
import { Button } from "~/components/ui/button";
import { NativeSelect } from "~/components/ui/native-select";

// Visite au showroom d'Uccle (feuille de route du 11/12/2026, chantier 7) :
// l'architecte vient avec son client, les produits du devis sont sortis.

export const meta = ({ matches }: { matches: { id?: string; data?: unknown }[] }) => [
  { title: pageTitle(translate(langOfMatches(matches), "Visite au showroom")) },
];

const isAdmin = (c: Awaited<ReturnType<typeof context>>) =>
  c.user?.role === "admin" && !canCreateQuotes(c);

export async function loader({ request }: LoaderFunctionArgs) {
  // Visites fermées : l'adresse mène aux échantillons (glossaire, défaut 9).
  if (!SHOWROOM_ENABLED) throw redirect("/app/echantillons");
  const c = await context(request);
  if (!c.user) throw redirect("/app");
  const admin = isAdmin(c);
  if (!admin && !canCreateQuotes(c)) throw redirect("/app");
  const u = new URL(request.url);
  const quoteId = Number(u.searchParams.get("devis"));
  const [rows, quotes, chosen] = await Promise.all([
    listVisits({ id: c.user.id, admin }),
    admin
      ? []
      : db.quote.findMany({
          where: { shop: c.shop, status: { not: "deleted" }, ...ownerWhere(ownerScope(c)) },
          orderBy: { updatedAt: "desc" },
          take: 40,
          select: { id: true, title: true, customer: true },
        }),
    !admin && Number.isSafeInteger(quoteId) && quoteId > 0
      ? visitItemsOf(c.shop, quoteId, ownerScope(c))
      : null,
  ]);
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  return {
    admin,
    tomorrow,
    created: u.searchParams.get("demandee"),
    quotes,
    chosen,
    visits: rows.map((v) => ({
      id: v.id,
      number: visitNumber(v.id),
      status: v.status,
      day: v.day.toISOString(),
      moment: parseMoment(v.moment),
      people: v.people,
      note: v.note,
      time: v.time,
      answer: v.answer,
      quote: v.quote ? { id: v.quote.id, title: v.quote.title } : null,
      who: admin ? (v.user.firm?.name ? `${v.user.name} · ${v.user.firm.name}` : v.user.name) : "",
      // Audit, constat 2 : la fenêtre de confirmation dit à qui part l'e-mail.
      email: admin ? v.user.email : "",
      items: readVisitItems(v.items),
    })),
  };
}

export async function action({ request }: ActionFunctionArgs) {
  if (!SHOWROOM_ENABLED) throw new Response("Page indisponible", { status: 404 });
  const c = await context(request);
  if (!c.user) throw new Response("Connexion requise", { status: 401 });
  const form = await request.formData();
  const intent = form.get("intent");
  if (intent === "request") {
    if (!canCreateQuotes(c) || c.user.id <= 0)
      return data({ error: "Ce compte ne demande pas de visite." }, { status: 403 });
    const r = await requestVisit(
      { shop: c.shop, userId: c.user.id, owner: ownerScope(c) },
      {
        quote: form.get("quote"),
        day: form.get("day"),
        moment: form.get("moment"),
        people: form.get("people"),
        note: form.get("note"),
      },
    );
    if (!r.ok) return data({ error: r.error }, { status: 400 });
    return redirect(`/app/showroom?demandee=${visitNumber(r.id)}`);
  }
  const id = Number(form.get("id"));
  if (!Number.isSafeInteger(id)) return data({ error: "Visite introuvable." }, { status: 400 });
  if (intent === "withdraw") {
    const r = await cancelOwnVisit(c.user.id, id);
    return r.ok ? { ok: true } : data({ error: r.error }, { status: 409 });
  }
  if (intent === "move") {
    if (!isAdmin(c)) throw new Response("Réservé à Mikado Deco", { status: 403 });
    const to = form.get("to");
    if (!isVisitStatus(to)) return data({ error: "État inconnu." }, { status: 400 });
    const r = await moveVisit(id, to, { time: form.get("time"), answer: form.get("answer") });
    return r.ok ? { ok: true } : data({ error: r.error }, { status: 409 });
  }
  throw new Response("Action inconnue", { status: 400 });
}

const OPEN: VisitStatus[] = ["requested", "confirmed"];

export default function Showroom() {
  const { t, tx } = useT();
  const { admin, tomorrow, created, quotes, chosen, visits } = useLoaderData<typeof loader>();
  const result = useActionData<{ error?: string; ok?: boolean }>();
  const busy = useNavigation().state !== "idle";
  const [params] = useSearchParams();
  const submit = useSubmit();
  const open = visits.filter((v) => OPEN.includes(v.status as VisitStatus));
  const closed = visits.filter((v) => !OPEN.includes(v.status as VisitStatus));
  const toConfirm = visits.filter((v) => v.status === "requested").length;
  return (
    <main id="contenu" className="workspace samples-page showroom-page">
      <header className="list-header">
        <div>
          <h1>{t("Visite au showroom")}</h1>
          <p className="muted">
            {admin
              ? toConfirm
                ? (toConfirm > 1 ? t("{toConfirm} visites à confirmer.", { toConfirm }) : t("{toConfirm} visite à confirmer.", { toConfirm }))
                : t("Aucune visite à confirmer.")
              : t("Venez avec votre client à Uccle : vos produits seront sortis.")}
          </p>
        </div>
      </header>
      {created && (
        <p className="samples-flash" role="status">
          {tx("Visite {created} demandée. Confirmation par e-mail.", { created })}
        </p>
      )}
      {result?.error && (
        <p className="error" role="alert">
          {result.error}
        </p>
      )}
      {!admin && (
        <section className="list-card samples-card" aria-labelledby="visit-new">
          <h2 id="visit-new" className="samples-section">
            {t("Proposer une visite")}
          </h2>
          <Form method="get" className="showroom-quote">
            <label>
              {t("Devis à préparer")}
              <NativeSelect
                name="devis"
                defaultValue={params.get("devis") ?? ""}
                onChange={(e) => submit(e.currentTarget.form, { replace: true })}
              >
                <option value="">{t("Sans devis, une simple visite")}</option>
                {quotes.map((q) => (
                  <option key={q.id} value={q.id}>
                    {q.title}
                    {q.customer ? ` · ${q.customer}` : ""}
                  </option>
                ))}
              </NativeSelect>
            </label>
          </Form>
          {chosen && (
            <Items
              items={chosen.items}
              empty={t("Aucun produit retenu : enregistrez d’abord le devis.")}
            />
          )}
          <Form method="post" className="showroom-form">
            <input type="hidden" name="intent" value="request" />
            {chosen && <input type="hidden" name="quote" value={chosen.id} />}
            <label>
              {t("Jour souhaité")}
              <DateInput name="day" min={tomorrow} required />
            </label>
            <fieldset className="samples-delivery">
              <legend>{t("Moment")}</legend>
              <label className="check">
                <input type="radio" name="moment" value="matin" defaultChecked />
                {t("Matin")}
              </label>
              <label className="check">
                <input type="radio" name="moment" value="apres-midi" />
                {t("Après-midi")}
              </label>
            </fieldset>
            <label>
              {t("Personnes")}
              <Input type="number" name="people" min={1} max={10} defaultValue={2} />
            </label>
            <label className="showroom-note">
              {t("Message (facultatif)")}
              <Input name="note" maxLength={1000} placeholder={t("Ex. essayer les deux canapés")} />
            </label>
            <Button variant="outline" type="submit" disabled={busy}>
              {t("Demander la visite")}
            </Button>
          </Form>
          <p className="muted field-hint">
            {t("Confirmation ou autre jour par e-mail.")}
          </p>
        </section>
      )}
      {open.length > 0 && (
        <section aria-labelledby="visits-open">
          <h2 id="visits-open" className="samples-section">
            {t("Prévues")}
          </h2>
          <div className="samples-list">
            {open.map((v) => (
              <Visit key={v.id} v={v} admin={admin} busy={busy} />
            ))}
          </div>
        </section>
      )}
      {closed.length > 0 && (
        <section aria-labelledby="visits-closed">
          <h2 id="visits-closed" className="samples-section">
            {t("Passées et annulées")}
          </h2>
          <div className="samples-list">
            {closed.map((v) => (
              <Visit key={v.id} v={v} admin={admin} busy={busy} />
            ))}
          </div>
        </section>
      )}
      {admin && !visits.length && (
        <section className="list-card">
          <EmptyState icon={<CalendarIcon />} title={t("Aucune visite demandée pour l'instant.")} />
        </section>
      )}
    </main>
  );
}

function Items({ items, empty }: { items: VisitItem[]; empty: string }) {
  const { t } = useT();
  if (!items.length) return <p className="muted samples-meta">{empty}</p>;
  return (
    <ul className="samples-items">
      {items.map((i, n) => (
        <li key={n}>
          {i.image ? <img src={sized(i.image, 120)} alt="" loading="lazy" /> : <span className="thumb" />}
          <span>
            <small className="muted">
              {i.vendor}
              {i.room ? ` · ${i.room}` : ""}
            </small>
            <strong>{tidy(i.title)}</strong>
            {(i.finish || i.sku) && (
              <small>
                {i.finish}
                {i.finish && i.sku ? " · " : ""}
                {i.sku ? t("réf. {sku}", { sku: i.sku }) : ""}
              </small>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}

type Row = ReturnType<typeof useLoaderData<typeof loader>>["visits"][number];

function Visit({ v, admin, busy }: { v: Row; admin: boolean; busy: boolean }) {
  const { t, tx } = useT();
  const status = v.status as VisitStatus;
  return (
    <article className="list-card samples-card" id={v.number}>
      <header className="samples-head">
        <div>
          <strong>
            {longDay(v.day)}
            {v.time ? ` à ${v.time}` : `, ${MOMENT_LABELS[v.moment].toLowerCase()}`}
          </strong>
          <span className="muted">
            {v.people > 1 ? tx("{number} · {people} personnes{v2}{v3}", { number: v.number, people: v.people, v2: v.quote ? ` · ${v.quote.title}` : "", v3: v.who ? ` · ${v.who}` : "" }) : tx("{number} · {people} personne{v2}{v3}", { number: v.number, people: v.people, v2: v.quote ? ` · ${v.quote.title}` : "", v3: v.who ? ` · ${v.who}` : "" })}
          </span>
        </div>
        <span className={`samples-status is-${status === "confirmed" ? "ready" : status}`}>
          {VISIT_LABELS[status] ?? status}
        </span>
      </header>
      {v.items.length > 0 && <Items items={v.items} empty="" />}
      {v.quote && !admin && (
        <p className="samples-meta">
          <Link to={`/app/quotes/${v.quote.id}`}>{t("Ouvrir le devis")}</Link>
        </p>
      )}
      {v.note && (
        <blockquote className="samples-note">
          <small className="muted">{admin ? t("Message de l'architecte") : t("Votre message")}</small>
          {v.note}
        </blockquote>
      )}
      {v.answer && (
        <blockquote className="samples-note">
          <small className="muted">{t("Mikado Pro")}</small>
          {v.answer}
        </blockquote>
      )}
      {admin && status === "requested" && (
        <Form method="post" className="samples-actions">
          <input type="hidden" name="id" value={v.id} />
          <input type="hidden" name="intent" value="move" />
          <div className="showroom-confirm">
            <label>
              {t("Heure")}
              <Input type="time" name="time" step={900} />
            </label>
            <label>
              {t("Message (requis pour un autre jour)")}
              <Input name="answer" maxLength={1000} placeholder={t("Ex. jeudi 17 à 10 h vous conviendrait ?")} />
            </label>
          </div>
          <div className="samples-buttons">
            <ConfirmAction
              name="to"
              value="confirmed"
              disabled={busy}
              title={(form) => t("Confirmer la visite à {time} ?", { time: String(form.get("time") || "…") })}
              description={t("Un e-mail part à {email}.", { email: v.email })}
              confirmLabel={t("Confirmer et envoyer")}
            >
              {t("Confirmer à cette heure")}
            </ConfirmAction>
            <ConfirmAction
              name="to"
              value="declined"
              className="text-button"
              disabled={busy}
              title={t("Proposer un autre jour ?")}
              description={(form) =>
                t("Un e-mail part à {email} avec votre message : « {message} »", {
                  email: v.email,
                  message: String(form.get("answer") || "").trim(),
                })
              }
              confirmLabel={t("Envoyer l'e-mail")}
            >
              {t("Proposer un autre jour")}
            </ConfirmAction>
          </div>
        </Form>
      )}
      {admin && status === "confirmed" && (
        <Form method="post" className="samples-actions">
          <input type="hidden" name="id" value={v.id} />
          <input type="hidden" name="intent" value="move" />
          <div className="samples-buttons">
            {canMoveVisit(status, "done") && (
              <Button variant="outline" type="submit" name="to" value="done" disabled={busy}>
                {t("Visite faite")}
              </Button>
            )}
            <ConfirmAction
              name="to"
              value="cancelled"
              className="text-button"
              disabled={busy}
              tone="danger"
              title={t("Annuler la visite {number} ?", { number: v.number })}
              description={t("Un e-mail part à {email}.", { email: v.email })}
              confirmLabel={t("Annuler et prévenir")}
            >
              {t("Annuler la visite")}
            </ConfirmAction>
          </div>
        </Form>
      )}
      {!admin && canCancelVisit(status) && (
        <Form method="post" className="samples-actions">
          <input type="hidden" name="id" value={v.id} />
          <Button variant="link" type="submit" name="intent" value="withdraw" disabled={busy}>
            {t("Annuler ma visite")}
          </Button>
        </Form>
      )}
    </article>
  );
}
