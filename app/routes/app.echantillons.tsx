import { FinishGallery } from "../components/samples/FinishGallery";
import { listSampleFinishes } from "../services/catalog.server";
import { useCatalogueLinks } from "../components/catalog/QuoteDestination";
import { isOneOf } from "../domain/one-of";
import { tidy } from "../domain/typography";
import {
  Form,
  Link,
  data,
  redirect,
  useActionData,
  useLoaderData,
  useLocation,
  useNavigation,
  useSearchParams,
  useFetcher,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import {
  canCreateQuotes,
  canAccessSamples, context,
  isMikadoDesk,
} from "../services/context.server";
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
  OPEN_SAMPLE_STATUSES,
} from "../domain/samples";
import {
  cancelOwnSampleRequest,
  createSampleRequest,
  listSampleRequests,
  moveSampleRequest,
} from "../services/samples.server";
import { listStock, warmSamples } from "../services/sample-stock.server";
import { currentBasket } from "../services/sample-basket.server";
import { StockBrowser } from "../components/samples/StockBrowser";
import { langOfMatches, screenDay, translate } from "../i18n/core";
import { useT } from "../i18n/react";
import { useEffect, useState } from "react";
import { ConfirmDialog } from "../components/ui/LazyDialogs";
import { useToast } from "../components/ui/Toast";
import { voirPlus } from "../lib/voir-plus";
import { VoirPlus } from "../components/VoirPlus";
import { BrandLink } from "../components/catalog/BrandLink";
import { Input } from "~/components/ui/input";
import { Button } from "~/components/ui/button";

export const meta = ({ matches }: { matches: { id?: string; data?: unknown }[] }) => [
  { title: pageTitle(translate(langOfMatches(matches), "Échantillons")) },
];

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  if (!c.user || !canAccessSamples(c)) throw redirect("/app");
  const admin = isMikadoDesk(c);
  if (!admin && (!canCreateQuotes(c) || c.user.id <= 0)) throw redirect("/app");
  if (admin && c.admin) void warmSamples(c.admin).catch(() => {});
  // Terminées : 25 par tranche, « Voir plus » (14/12/2026).
  const done = voirPlus(request.url, "terminees");
  const params = new URL(request.url).searchParams;
  const tab = params.get("onglet");
  const query = params.get("q")?.trim().slice(0, 100) || "";
  const after = params.get("apres")?.slice(0, 1024) || "";
  const choosing = !admin && !["selection", "demandes", "terminees", "magasin"].includes(tab || "");
  const [lists, stock, basket, catalogue] = await Promise.all([
    listSampleRequests({ id: c.user.id, admin }, done.take),
    listStock().catch(() => []),
    admin || c.user.id <= 0 ? null : currentBasket(c.user.id),
    choosing ? listSampleFinishes(c.admin, query, after).catch(() => null) : null,
  ]);
  const now = new Date();
  const { items: closed, ...closedPage } = done.cut(lists.closed);
  const rows = [...lists.open, ...closed];
  return {
    admin,
    basket,
    catalogue,
    query,
    after,
    closedPage,
    // Échantillons en main : la liste entière, rangée à l'écran par marque puis
    // par famille de matière (StockBrowser).
    inStore: stock.map((r) => ({ vendor: r.vendor, model: r.model, finish: r.finish, kind: r.kind, group: r.group, note: r.note })),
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
  if (!canAccessSamples(c)) throw new Response(null, { status: 403 });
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
    if (!isMikadoDesk(c)) throw new Response("Réservé à Mikado Deco", { status: 403 });
    const to = form.get("to");
    if (!isStatus(to)) return data({ error: "État inconnu." }, { status: 400 });
    const r = await moveSampleRequest(id, to, String(form.get("answer") || ""));
    return r.ok ? { ok: true } : data({ error: r.error }, { status: 409 });
  }
  throw new Response("Action inconnue", { status: 400 });
}


const OPEN = OPEN_SAMPLE_STATUSES;

export default function Echantillons() {
  const keepQuote = useCatalogueLinks();
  const { t, tx } = useT();
  const page = useLoaderData<typeof loader>();
  const { admin, created, requests, inStore, closedPage } = page;
  const result = useActionData<{ error?: string; ok?: boolean }>();
  const busy = useNavigation().state !== "idle";
  const open = requests.filter((r) => isOneOf(OPEN, r.status));
  const closed = requests.filter((r) => !isOneOf(OPEN, r.status));
  const toPrepare = requests.filter((r) => r.status === "requested").length;
  const { hash } = useLocation();
  const linked = requests.find((r) => "#" + r.number === hash);
  const tab = useSearchParams()[0].get("onglet");
  const done = linked ? !isOneOf(OPEN, linked.status) : tab === "terminees";
  const history = <section className="mk-history">
      {created && (
        <p className="samples-flash" role="status">
          {tx("Demande {created} envoyée. Un e-mail suit quand c’est prêt.", { created })}
        </p>
      )}
      {result?.error && (
        <p className="error" role="alert">
          {t(result.error)}
        </p>
      )}
      {/* En cours / Terminées en onglets (audit architecte, constat 11) :
          trente demandes ne font plus une page sans fin. */}
      <nav className="samples-tabs" aria-label={t("Demandes d'échantillons")}>
        <Link to={keepQuote(admin ? "/app/echantillons" : "/app/echantillons?onglet=demandes")} aria-current={done ? undefined : "page"} replace preventScrollReset>
          {t("En cours")} <span className="muted">{open.length}</span>
        </Link>
        <Link to={keepQuote("/app/echantillons?onglet=terminees")} aria-current={done ? "page" : undefined} replace preventScrollReset>
          {t("Terminées")} <span className="muted">{closed.length}</span>
        </Link>
      </nav>
      {(done ? closed : open).length === 0 ? (
        <p className="muted samples-empty">
          {done
            ? t("Aucune demande terminée.")
            : admin
              ? t("Aucune demande en cours.")
              : t("Vous n’avez pas encore envoyé de demande.")}
        </p>
      ) : (
        <div className="samples-list">
          {(done ? closed : open).map((r) => (
            <Request key={r.id} r={r} admin={admin} busy={busy} />
          ))}
          {done && <VoirPlus page={{ ...closedPage, items: closed }} />}
        </div>
      )}
  </section>;
  if (!admin && page.basket) {
    return <FinishGallery page={page} current={page.basket} history={history}
      tab={linked || created ? "demandes" : tab || ""} />;
  }
  return (
    <main className="workspace samples-page mk-finishes">
      <header className="list-header mk-heading">
        <div>
          <h1>{t("Échantillons")}</h1>
          {admin && (
            <p className="muted">
              {toPrepare
                ? (toPrepare > 1 ? t("{toPrepare} demandes à préparer.", { toPrepare }) : t("{toPrepare} demande à préparer.", { toPrepare }))
                : t("Aucune demande à préparer.")}
            </p>
          )}
        </div>
        <div className="samples-header-actions">
          <Button asChild variant="secondary" className="mk-action">
            <Link to="/app/echantillons/magasin">{admin ? t("Échantillons en main") : t("Au magasin")}</Link>
          </Button>

        </div>
      </header>
      {history}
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
          <StockBrowser
            rows={inStore}
            editHref={admin ? (v) => `/app/echantillons/magasin?marque=${encodeURIComponent(v)}` : undefined}
          />
        )}
      </section>
    </main>
  );
}

type Row = ReturnType<typeof useLoaderData<typeof loader>>["requests"][number];

function Request({ r, admin, busy }: { r: Row; admin: boolean; busy: boolean }) {
  const { t, lang } = useT();
  const keepQuote = useCatalogueLinks();
  const status = r.status;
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
          {r.overdue ? t("À rendre") : isStatus(status) ? STATUS_LABELS[status] : status}
        </span>
      </header>
      {status !== "cancelled" && (
        <ol className="samples-steps" aria-label={t("Avancement")}>
          {steps.map(([label, at]) => (
            <li key={label} className={at ? "done" : undefined}>
              <span>{label}</span>
              {at && <small>{screenDay(lang, at)}</small>}
            </li>
          ))}
        </ol>
      )}
      <p className="samples-meta muted">
        {DELIVERY_LABELS[r.delivery]}
        {r.neededBy ? t(" · à recevoir avant le {v1}", { v1: screenDay(lang, r.neededBy) }) : ""}
      </p>
      <ul className="samples-items">
        {r.items.map((i) => (
          <li key={i.id}>
            {i.image ? <img src={sized(i.image, 120)} alt="" loading="lazy" /> : <span className="thumb" />}
            <span>
              <small className="muted">
                <BrandLink vendor={i.vendor} />
              </small>
              <Link to={keepQuote(`/app/catalogue/${i.productId.split("/").pop()}?variante=${i.variantId.split("/").pop()}`)}>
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
          <small className="muted">{t("Réponse de Mikado Pro")}</small>
          {r.answer}
        </blockquote>
      )}
      {admin && nextStatuses(status).length > 0 && (
        <Form method="post" className="samples-actions">
          <input type="hidden" name="id" value={r.id} />
          <input type="hidden" name="intent" value="move" />
          <label>
            {t("Mot pour l'architecte (facultatif)")}
            <Input name="answer" maxLength={1000} placeholder={t("Ex. le Hallingdal 130 arrive jeudi")} />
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
      {!admin && canCancelOwn(status) && <Withdraw id={r.id} number={r.number} />}
    </article>
  );
}

/** Retirer sa demande prévient Mikado Deco : on le dit avant. */
function Withdraw({ id, number }: { id: number; number: string }) {
  const { t } = useT();
  const toast = useToast();
  const f = useFetcher<{ ok?: boolean; error?: string }>();
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    if (f.state !== "idle" || !f.data) return;
    setConfirm(false);
    if (f.data.ok) toast(t("Demande {number} retirée. Mikado Pro est prévenu.", { number }));
  }, [f.state, f.data]);
  return (
    <div className="samples-actions">
      <Button variant="link" type="button" onClick={() => setConfirm(true)}>
        {t("Retirer ma demande")}
      </Button>
      {f.data?.error && (
        <p className="error" role="alert">
          {t(f.data.error)}
        </p>
      )}
      {confirm && (
        <ConfirmDialog
          title={t("Retirer la demande {number} ?", { number })}
          confirmLabel={t("Retirer la demande")}
          danger
          busy={f.state !== "idle"}
          onClose={() => setConfirm(false)}
          onConfirm={() =>
            f.submit({ intent: "withdraw", id: String(id) }, { method: "post", action: "/app/echantillons" })
          }
        >
          <p>{t("Mikado Pro reçoit un e-mail et ne prépare rien.")}</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
