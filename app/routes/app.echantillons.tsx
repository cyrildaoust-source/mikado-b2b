import { dateFiche } from "~/lib/dates";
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
import { ConfirmAction } from "../components/ui/ConfirmAction";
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
import { listStock, warmSamples } from "../services/sample-stock.server";
import { StockBrowser } from "../components/samples/StockBrowser";
import { langOfMatches, translate, screenIntl } from "../i18n/core";
import { SamplesNav } from "../components/samples/SamplesNav";
import { useT } from "../i18n/react";
import { Input } from "~/components/ui/input";
import { Button } from "~/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import { ChevronDownIcon, PackageIcon } from "lucide-react";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "~/components/ui/empty";

// Échantillons suivis (feuille de route du 11/12/2026, chantier 6) : une
// demande enregistrée, de la sélection au retour. L'architecte voit les
// siennes ; Mikado Deco les voit toutes et les fait avancer.

export const meta = ({ matches }: { matches: { id?: string; data?: unknown }[] }) => [
  { title: pageTitle(translate(langOfMatches(matches), "Échantillons")) },
];

// Le compte Mikado Deco voit toujours la file des demandes reçues, démo
// comprise : il ne demande pas d'échantillons (relecture 3, défaut 17).
const isAdmin = (c: Awaited<ReturnType<typeof context>>) => c.user?.role === "admin";

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  if (!c.user) throw redirect("/app");
  const admin = isAdmin(c);
  if (!admin && !canCreateQuotes(c)) throw redirect("/app");
  // Préchauffage : les listes à cocher se lisent pendant que Mikado Deco
  // regarde cette page, et « Échantillons en main » s'ouvre ensuite d'un coup.
  if (admin && c.admin) void warmSamples(c.admin).catch(() => {});
  const [rows, stock] = await Promise.all([
    listSampleRequests({ id: c.user.id, admin }),
    listStock().catch(() => []),
  ]);
  const now = new Date();
  return {
    admin,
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
      // Audit, constat 2 : la fenêtre de confirmation dit à qui part l'e-mail.
      email: admin ? r.user.email : "",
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

const day = (iso: string) => dateFiche(iso);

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
    <main id="contenu" className="workspace samples-page">
      <header className="list-header">
        <div>
          <h1>{t("Échantillons")}</h1>
          {admin && toPrepare > 0 && (
            <p className="muted">
              {toPrepare > 1 ? t("{toPrepare} demandes à préparer", { toPrepare }) : t("{toPrepare} demande à préparer", { toPrepare })}
            </p>
          )}
        </div>
        <div className="samples-header-actions">
          {admin ? null : (
            // Un seul primaire, deux façons de demander (relecture du 14/12/2026, constat 60).
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button>
                  {t("Nouvelle demande")}
                  <ChevronDownIcon aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-72">
                <DropdownMenuItem asChild>
                  <Link to="/app/selection" className="grid gap-0.5">
                    <span>{t("Depuis ma sélection")}</span>
                    <span className="text-xs text-muted-foreground">
                      {t("Les finitions ajoutées depuis le catalogue")}
                    </span>
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link to="/app/echantillons/magasin" className="grid gap-0.5">
                    <span>{t("Parmi les échantillons du magasin")}</span>
                    <span className="text-xs text-muted-foreground">
                      {t("Ce que nous avons en main à Uccle")}
                    </span>
                  </Link>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </header>
      {/* 16 px sous les onglets, comme Devis, Commandes et le magasin
          (relecture 7, défaut 9). */}
      {admin && (
        <div className="mb-4">
          <SamplesNav current="demandes" />
        </div>
      )}
      {created && (
        <p className="samples-flash" role="status">
          {tx("Demande {created} envoyée. Un e-mail suit quand c’est prêt.", { created })}
        </p>
      )}
      {result?.error && (
        <p className="error" role="alert">
          {result.error}
        </p>
      )}
      {!requests.length ? (
        // État vide commun (relecture du 15/12/2026, défaut 29) ; l'action
        // reste celle de l'en-tête, pas en double.
        <section className="list-card">
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <PackageIcon />
              </EmptyMedia>
              <EmptyTitle>{admin ? t("Aucune demande à préparer") : t("Aucune demande")}</EmptyTitle>
              <EmptyDescription>
                {admin
                  ? t("Les demandes des architectes arrivent ici")
                  : t("Depuis votre sélection ou parmi les échantillons du magasin")}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        </section>
      ) : (
        <>
          {open.length > 0 && (
            <section aria-labelledby="samples-open">
              <h2 id="samples-open" className="samples-section">
                {admin ? t("À traiter") : t("En cours")}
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
      {inStore.length > 0 && (
      <section aria-labelledby="samples-in-store" className="samples-in-store">
        <h2 id="samples-in-store" className="samples-section">
          {t("Au magasin")}
        </h2>
        <StockBrowser
          rows={inStore}
          editHref={admin ? (v) => `/app/echantillons/magasin?marque=${encodeURIComponent(v)}` : undefined}
        />
      </section>
      )}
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
            <Input name="answer" maxLength={1000} placeholder={t("Ex. le Hallingdal 130 arrive jeudi")} />
          </label>
          <div className="samples-buttons">
            {nextStatuses(status).map((to) => (
              <ConfirmAction
                key={to}
                name="to"
                value={to}
                disabled={busy}
                className={to === "cancelled" ? "text-button" : undefined}
                // Prête, envoyée, annulée : un e-mail part à l'architecte.
                confirm={to === "ready" || to === "sent" || to === "cancelled"}
                tone={to === "cancelled" ? "danger" : "primary"}
                title={
                  to === "ready"
                    ? t("{number} prête au magasin ?", { number: r.number })
                    : to === "sent"
                      ? t("{number} envoyée ?", { number: r.number })
                      : t("Annuler la demande {number} ?", { number: r.number })
                }
                description={(form) =>
                  t("Un e-mail part à {email}.", { email: r.email }) +
                  (String(form.get("answer") || "").trim() ? " " + t("Votre mot y figure.") : "")
                }
                confirmLabel={to === "cancelled" ? t("Annuler et prévenir") : t("Envoyer l'e-mail")}
              >
                {ACTION_LABELS[to]}
              </ConfirmAction>
            ))}
          </div>
        </Form>
      )}
      {!admin && canCancelOwn(status) && (
        <Form method="post" className="samples-actions">
          <input type="hidden" name="id" value={r.id} />
          <Button variant="link" type="submit" name="intent" value="withdraw" disabled={busy}>
            {t("Retirer ma demande")}
          </Button>
        </Form>
      )}
    </article>
  );
}
