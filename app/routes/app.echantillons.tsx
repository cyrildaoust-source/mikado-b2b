import { tidy } from "../domain/typography";
import {
  Form,
  Link,
  data,
  redirect,
  useActionData,
  useLoaderData,
  useNavigation,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import { canCreateQuotes, context } from "../services/context.server";
import { pageTitle } from "../domain/brand";
import { sized } from "../components/catalog/image";
import {
  ACTION_LABELS,
  canCancelOwn,
  DELIVERY_LABELS,
  isOverdue,
  isStatus,
  nextStatuses,
  parseDelivery,
  sampleNumber,
  STATUS_LABELS,
  type SampleStatus,
} from "../domain/samples";
import {
  cancelOwnSampleRequest,
  createSampleRequest,
  listSampleRequests,
  moveSampleRequest,
} from "../services/samples.server";
import { listStock } from "../services/sample-stock.server";
import { langOfMatches, translate, screenIntl } from "../i18n/core";
import { useT } from "../i18n/react";

// Échantillons suivis (feuille de route du 11/12/2026, chantier 6) : une
// demande enregistrée, de la sélection au retour. L'architecte voit les
// siennes ; Mikado Deco les voit toutes et les fait avancer.

export const meta = ({ matches }: { matches: { id?: string; data?: unknown }[] }) => [
  { title: pageTitle(translate(langOfMatches(matches), "Échantillons")) },
];

const isAdmin = (c: Awaited<ReturnType<typeof context>>) =>
  c.user?.role === "admin" && !canCreateQuotes(c);

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  if (!c.user) throw redirect("/app");
  const admin = isAdmin(c);
  if (!admin && !canCreateQuotes(c)) throw redirect("/app");
  const [rows, stock] = await Promise.all([
    listSampleRequests({ id: c.user.id, admin }),
    listStock().catch(() => []),
  ]);
  const now = new Date();
  // Échantillons en main (12/12/2026) : résumé par marque et par groupe, sur
  // cette page aussi, pour qu'on les voie sans ouvrir la liste à cocher.
  const inStore = new Map<string, Map<string, number>>();
  for (const r of stock) {
    const groups = inStore.get(r.vendor) ?? new Map<string, number>();
    const g = r.group || r.model || "Finitions";
    groups.set(g, (groups.get(g) ?? 0) + 1);
    inStore.set(r.vendor, groups);
  }
  return {
    admin,
    inStore: [...inStore].map(([vendor, groups]) => ({
      vendor,
      total: [...groups.values()].reduce((a, b) => a + b, 0),
      groups: [...groups].map(([name, count]) => ({ name, count })),
    })),
    created: new URL(request.url).searchParams.get("envoyee"),
    requests: rows.map((r) => ({
      id: r.id,
      number: sampleNumber(r.id),
      status: r.status,
      delivery: parseDelivery(r.delivery),
      project: r.project,
      note: r.note,
      answer: r.answer,
      neededBy: r.neededBy?.toISOString() ?? null,
      createdAt: r.createdAt.toISOString(),
      readyAt: r.readyAt?.toISOString() ?? null,
      sentAt: r.sentAt?.toISOString() ?? null,
      returnedAt: r.returnedAt?.toISOString() ?? null,
      overdue: isOverdue(r, now),
      who: admin ? r.user.firm?.name ? `${r.user.name} · ${r.user.firm.name}` : r.user.name : "",
      items: r.items.map((i) => ({
        id: i.id,
        vendor: i.vendor,
        title: i.title,
        finish: i.finish,
        sku: i.sku,
        image: i.image,
        productId: i.productId,
        variantId: i.variantId,
      })),
    })),
  };
}

export async function action({ request }: ActionFunctionArgs) {
  const c = await context(request);
  if (!c.user) throw new Response("Connexion requise", { status: 401 });
  const form = await request.formData();
  const intent = form.get("intent");
  if (intent === "create") {
    if (!canCreateQuotes(c) || c.user.id <= 0)
      return data({ error: "Ce compte ne demande pas d'échantillons." }, { status: 403 });
    const r = await createSampleRequest(c.user.id, {
      items: form.get("items"),
      project: form.get("project"),
      neededBy: form.get("before"),
      delivery: form.get("delivery"),
      note: form.get("note"),
    });
    if (!r.ok) return data({ error: r.error }, { status: 400 });
    return redirect(`/app/echantillons?envoyee=${sampleNumber(r.id)}`);
  }
  const id = Number(form.get("id"));
  if (!Number.isSafeInteger(id)) return data({ error: "Demande introuvable." }, { status: 400 });
  if (intent === "withdraw") {
    const r = await cancelOwnSampleRequest(c.user.id, id);
    return r.ok ? { ok: true } : data({ error: r.error }, { status: 409 });
  }
  if (intent === "move") {
    if (!isAdmin(c)) throw new Response("Réservé à Mikado Deco", { status: 403 });
    const to = form.get("to");
    if (!isStatus(to)) return data({ error: "État inconnu." }, { status: 400 });
    const r = await moveSampleRequest(id, to, String(form.get("answer") || ""));
    return r.ok ? { ok: true } : data({ error: r.error }, { status: 409 });
  }
  throw new Response("Action inconnue", { status: 400 });
}

const day = (iso: string) =>
  new Date(iso).toLocaleDateString(screenIntl(), { timeZone: "Europe/Brussels" });

const OPEN: SampleStatus[] = ["requested", "ready", "sent"];

export default function Echantillons() {
  const { t, tx } = useT();
  const { admin, created, requests, inStore } = useLoaderData<typeof loader>();
  const result = useActionData<{ error?: string; ok?: boolean }>();
  const busy = useNavigation().state !== "idle";
  const open = requests.filter((r) => OPEN.includes(r.status as SampleStatus));
  const closed = requests.filter((r) => !OPEN.includes(r.status as SampleStatus));
  const toPrepare = requests.filter((r) => r.status === "requested").length;
  return (
    <main className="workspace samples-page">
      <header className="list-header">
        <div>
          <h1>{t("Échantillons")}</h1>
          <p className="muted">
            {admin
              ? toPrepare
                ? (toPrepare > 1 ? t("{toPrepare} demandes à préparer.", { toPrepare }) : t("{toPrepare} demande à préparer.", { toPrepare }))
                : t("Aucune demande à préparer.")
              : t("Vos demandes d'échantillons, de la demande au retour.")}
          </p>
        </div>
        <div className="samples-header-actions">
          <Link to="/app/echantillons/magasin" className="button">
            {admin ? t("Échantillons en main") : t("Au magasin")}
          </Link>
          {!admin && (
            <Link to="/app/selection" className="button">
              {t("Demander depuis ma sélection")}
            </Link>
          )}
        </div>
      </header>
      {created && (
        <p className="samples-flash" role="status">
          {tx("Demande {created} envoyée à Mikado Pro. Vous recevrez un e-mail quand les échantillons seront prêts ou envoyés.", { created })}
        </p>
      )}
      {result?.error && (
        <p className="error" role="alert">
          {result.error}
        </p>
      )}
      {!requests.length ? (
        <section className="list-card empty-state samples-empty">
          <p>
            <strong>{t("Aucune demande pour l'instant.")}</strong>
          </p>
          {!admin && (
            <p className="muted">
              {tx("Sur une fiche du {lien}, choisissez une finition puis « Ajouter à ma sélection ». Dans {lien1}, cochez « Je veux un échantillon » et envoyez la demande.", { lien: <Link to="/app/catalogue">{t("catalogue")}</Link>, lien1: <Link to="/app/selection">{t("Ma sélection")}</Link> })}
            </p>
          )}
        </section>
      ) : (
        <>
          {open.length > 0 && (
            <section aria-labelledby="samples-open">
              <h2 id="samples-open" className="samples-section">
                {t("En cours")}
              </h2>
              <div className="samples-list">
                {open.map((r) => (
                  <Request key={r.id} r={r} admin={admin} busy={busy} />
                ))}
              </div>
            </section>
          )}
          {closed.length > 0 && (
            <section aria-labelledby="samples-closed">
              <h2 id="samples-closed" className="samples-section">
                {t("Terminées")}
              </h2>
              <div className="samples-list">
                {closed.map((r) => (
                  <Request key={r.id} r={r} admin={admin} busy={busy} />
                ))}
              </div>
            </section>
          )}
        </>
      )}
      <section aria-labelledby="samples-in-store" className="samples-in-store">
        <h2 id="samples-in-store" className="samples-section">
          {t("Échantillons en main")}
        </h2>
        {!inStore.length ? (
          <section className="list-card empty-state samples-empty">
            <p>
              <strong>{t("La liste est vide.")}</strong>
            </p>
            {admin && (
              <p className="muted">
                <Link to="/app/echantillons/magasin">{t("Cochez vos échantillons, marque par marque.")}</Link>
              </p>
            )}
          </section>
        ) : (
          <div className="list-card stock-summary">
            {inStore.map((v) => (
              <div key={v.vendor} className="stock-summary-row">
                <div className="stock-summary-head">
                  <h3>{v.vendor}</h3>
                  <span className="muted">{tx("{total} en main", { total: v.total })}</span>
                  <Link
                    to={`/app/echantillons/magasin${admin ? `?marque=${encodeURIComponent(v.vendor)}` : ""}`}
                    className="text-button"
                  >
                    {admin ? t("Modifier") : t("Voir le détail")}
                  </Link>
                </div>
                <p>
                  {v.groups.map((g, i) => (
                    <span key={g.name}>
                      {i > 0 && " · "}
                      {g.name} <span className="muted">({g.count})</span>
                    </span>
                  ))}
                </p>
              </div>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}

type Row = ReturnType<typeof useLoaderData<typeof loader>>["requests"][number];

function Request({ r, admin, busy }: { r: Row; admin: boolean; busy: boolean }) {
  const { t } = useT();
  const status = r.status as SampleStatus;
  const steps: [string, string | null][] = [
    ["Demandée", r.createdAt],
    [r.delivery === "envoi" ? "Envoyée" : "Prête au magasin", r.delivery === "envoi" ? r.sentAt ?? r.readyAt : r.readyAt ?? r.sentAt],
    ["Rendue", r.returnedAt],
  ];
  return (
    <article className="list-card samples-card" id={r.number}>
      <header className="samples-head">
        <div>
          <strong>
            {r.number}
            {r.project ? ` · ${r.project}` : ""}
          </strong>
          {r.who && <span className="muted">{r.who}</span>}
        </div>
        <span className={`samples-status is-${status}${r.overdue ? " is-overdue" : ""}`}>
          {r.overdue ? t("À rendre") : STATUS_LABELS[status] ?? status}
        </span>
      </header>
      {status !== "cancelled" && (
        <ol className="samples-steps" aria-label={t("Avancement")}>
          {steps.map(([label, at]) => (
            <li key={label} className={at ? "done" : undefined}>
              <span>{label}</span>
              {at && <small>{day(at)}</small>}
            </li>
          ))}
        </ol>
      )}
      <p className="samples-meta muted">
        {DELIVERY_LABELS[r.delivery]}
        {r.neededBy ? t(" · à recevoir avant le {v1}", { v1: day(r.neededBy) }) : ""}
      </p>
      <ul className="samples-items">
        {r.items.map((i) => (
          <li key={i.id}>
            {i.image ? <img src={sized(i.image, 120)} alt="" loading="lazy" /> : <span className="thumb" />}
            <span>
              <small className="muted">{i.vendor}</small>
              <Link to={`/app/catalogue/${i.productId.split("/").pop()}?variante=${i.variantId.split("/").pop()}`}>
                {tidy(i.title)}
              </Link>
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
      {r.note && (
        <blockquote className="samples-note">
          <small className="muted">{admin ? t("Message de l'architecte") : t("Votre message")}</small>
          {r.note}
        </blockquote>
      )}
      {r.answer && (
        <blockquote className="samples-note">
          <small className="muted">{t("Mikado Pro")}</small>
          {r.answer}
        </blockquote>
      )}
      {admin && nextStatuses(status).length > 0 && (
        <Form method="post" className="samples-actions">
          <input type="hidden" name="id" value={r.id} />
          <input type="hidden" name="intent" value="move" />
          <label>
            {t("Mot pour l'architecte (facultatif)")}
            <input name="answer" maxLength={1000} placeholder={t("Ex. le Hallingdal 130 arrive jeudi")} />
          </label>
          <div className="samples-buttons">
            {nextStatuses(status).map((to) => (
              <button
                key={to}
                type="submit"
                name="to"
                value={to}
                disabled={busy}
                className={to === "cancelled" ? "text-button" : undefined}
              >
                {ACTION_LABELS[to]}
              </button>
            ))}
          </div>
        </Form>
      )}
      {!admin && canCancelOwn(status) && (
        <Form method="post" className="samples-actions">
          <input type="hidden" name="id" value={r.id} />
          <button type="submit" name="intent" value="withdraw" className="text-button" disabled={busy}>
            {t("Retirer ma demande")}
          </button>
        </Form>
      )}
    </article>
  );
}
