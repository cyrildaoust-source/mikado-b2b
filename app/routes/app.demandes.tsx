import { useEffect, useState } from "react";
import {
  Link,
  data,
  redirect,
  useFetcher,
  useLoaderData,
  useLocation,
  useSearchParams,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import { canAccessSamples, context, isExternal, ownerScope, ownerWhere } from "../services/context.server";
import { readForm } from "../services/form.server";
import db from "../db.server";
import {
  answerRequest,
  createRequest,
  listFeed,
  RequestRefused,
} from "../services/requests.server";
import { readAnswer, readRequest, type FeedRow } from "../domain/requests";
import { isRequestKind, REQUEST_STATUSES, type RequestStatus } from "../domain/request-options";
import { pageTitle } from "../domain/brand";
import { isOneOf } from "../domain/one-of";
import { RequestDialog } from "../components/requests/RequestDialog";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import { useToast } from "../components/ui/Toast";
import { langOfMatches, screenDay, translate } from "../i18n/core";
import { useT } from "../i18n/react";
import { publicError } from "../services/errors.server";
import { Button } from "~/components/ui/button";
import { NativeSelect } from "~/components/ui/native-select";
import { Textarea } from "~/components/ui/textarea";

// Boîte « Demandes » (audit architecte, constat 18, 15/12/2026) : tout ce qui
// a été écrit à Mikado Deco depuis l'outil, son statut et la réponse.

export const meta = ({ matches }: { matches: { id?: string; data?: unknown }[] }) => [
  { title: pageTitle(translate(langOfMatches(matches), "Demandes")) },
];

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  if (!c.user) throw redirect("/app");
  const admin = !isExternal(c) && c.user.role === "admin";
  const owner = ownerScope(c);
  const [feed, quotes] = await Promise.all([
    listFeed(c.shop, { userId: c.user.id, owner, admin, samples: canAccessSamples(c) }),
    admin
      ? []
      : db.quote.findMany({
          where: { shop: c.shop, ...ownerWhere(owner) },
          orderBy: { updatedAt: "desc" },
          take: 30,
          select: { id: true, title: true },
        }),
  ]);
  return { feed, quotes, admin };
}

export async function action({ request }: ActionFunctionArgs) {
  const c = await context(request);
  if (!c.user) throw new Response("Connexion requise", { status: 401 });
  const form = await readForm(request);
  try {
    if (form.get("intent") === "answer") {
      if (isExternal(c) || c.user.role !== "admin")
        throw new Response("Réservé à Mikado Deco", { status: 403 });
      const read = readAnswer(form);
      if ("error" in read) return data({ error: read.error }, { status: 400 });
      await answerRequest(c.shop, Number(form.get("id")), read, c.actor);
      return { ok: true };
    }
    if (c.user.role === "admin" || c.user.id <= 0)
      return data({ error: "Seul un compte architecte écrit une demande." }, { status: 403 });
    const read = readRequest(form);
    if ("error" in read) return data({ error: read.error }, { status: 400 });
    const id = await createRequest(c.shop, c.user, ownerScope(c), read);
    return { ok: true, id };
  } catch (e) {
    if (e instanceof RequestRefused) return data(publicError(e, "demandes"), { status: 409 });
    throw e;
  }
}

export default function Demandes() {
  const { t } = useT();
  const { feed, quotes, admin } = useLoaderData<typeof loader>();
  const [params, setParams] = useSearchParams();
  const { hash } = useLocation();
  const [anchor, setAnchor] = useState("");
  useEffect(() => setAnchor(hash), [hash]);
  const selected = anchor && feed.find((r) => anchor === `#demande-${r.key}`);
  const done = selected ? selected.state === "done" : params.get("onglet") === "terminees";
  useEffect(() => {
    if (selected) document.getElementById(`demande-${selected.key}`)?.scrollIntoView({ block: "nearest" });
  }, [selected]);
  // Lien direct (fiche introuvable, e-mail) : ?type=prix&produit=…&titre=…
  const asked = params.get("type");
  const [writing, setWriting] = useState(!admin && isRequestKind(asked));
  const open = feed.filter((r) => r.state !== "done");
  const closed = feed.filter((r) => r.state === "done");
  const shown = done ? closed : open;
  const tab = (key: "" | "terminees") => {
    const p = new URLSearchParams(params);
    if (key) p.set("onglet", key);
    else p.delete("onglet");
    return `?${p}`;
  };
  return (
    <main className="workspace">
      <header className="list-header">
        <h1>{t("Demandes")}</h1>
        {!admin && (
          <Button type="button" onClick={() => setWriting(true)}>
            {t("Nouvelle demande")}
          </Button>
        )}
      </header>
      {!admin && <p className="service-note">{t("Mikado Pro vous répond dans Demandes et par e-mail.")} {t("Première réponse visée sous un jour ouvré.")}</p>}
      <nav className="requests-tabs" aria-label={t("Demandes")}>
        <Link to={tab("")} aria-current={done ? undefined : "page"} replace>
          {t("En cours")} <span className="muted">{open.length}</span>
        </Link>
        <Link to={tab("terminees")} aria-current={done ? "page" : undefined} replace>
          {t("Terminées")} <span className="muted">{closed.length}</span>
        </Link>
      </nav>
      {shown.length === 0 ? (
        <p className="muted requests-empty">
          {done ? t("Aucune demande terminée.") : t("Aucune demande en cours.")}
        </p>
      ) : (
        <ul className="requests-list">
          {shown.map((r) => (
            <RequestItem key={r.key} r={r} admin={admin} />
          ))}
        </ul>
      )}
      {writing && (
        <RequestDialog
          kind={isRequestKind(asked) ? asked : "autre"}
          product={
            params.get("produit")
              ? { id: params.get("produit")!, title: params.get("titre") || "" }
              : undefined
          }
          quotes={quotes}
          quote={String(quotes.find((q) => String(q.id) === params.get("devis"))?.id ?? "")}
          subject={params.has("piece") ? t("Pièce détachée") : undefined}
          kinds={params.has("piece") ? ["autre"] : undefined}
          message={params.has("piece")
            ? t("Je recherche une pièce détachée pour {ref}", { ref: params.get("piece")?.slice(0, 140) || "…" }) : ""}
          onClose={() => {
            setWriting(false);
            if (asked) {
              const p = new URLSearchParams(params);
              ["type", "produit", "titre", "piece"].forEach((k) => p.delete(k));
              setParams(p, { replace: true });
            }
          }}
        />
      )}
    </main>
  );
}

function RequestItem({ r, admin }: { r: FeedRow; admin: boolean }) {
  const { t, lang } = useT();
  return (
    <li className={`requests-item is-${r.state}`} id={`demande-${r.key}`}>
      <div className="requests-item-head">
        <strong>
          {t(r.kindLabel)}
          {r.title && ` · ${r.title}`}
        </strong>
        <span className="requests-status">{t(r.statusLabel)}</span>
      </div>
      <p className="muted requests-meta">
        {[screenDay(lang, r.createdAt), r.who, r.quoteTitle].filter(Boolean).join(" · ")}
        {r.href && (
          <>
            {" · "}
            <Link to={r.href}>
              {t("Voir")}<span className="sr-only"> {r.title || r.quoteTitle || t(r.kindLabel)}</span>
            </Link>
          </>
        )}
      </p>
      {r.message && <p className="requests-text">{r.message}</p>}
      {r.answer && (
        <blockquote className="requests-answer">
          <span>{t("Réponse de Mikado Pro")}</span>
          {r.answer}
        </blockquote>
      )}
      {admin && r.source === "request" && <AnswerForm r={r} />}
    </li>
  );
}

/** Mikado Deco répond : l'architecte reçoit la réponse par e-mail. */
const REQUEST_STATUS_KEYS = REQUEST_STATUSES.map((s) => s.key);

function AnswerForm({ r }: { r: FeedRow }) {
  const { t } = useT();
  const toast = useToast();
  const f = useFetcher<{ ok?: boolean; error?: string }>();
  const [status, setStatus] = useState<RequestStatus>(r.state === "done" ? "answered" : r.state);
  const [answer, setAnswer] = useState(r.answer);
  const [confirm, setConfirm] = useState(false);
  const busy = f.state !== "idle";
  const error = !busy && !confirm && f.data?.error;
  useEffect(() => {
    if (busy || !f.data) return;
    setConfirm(false);
    if (f.data.ok) toast(t("Réponse envoyée."));
  }, [busy, f.data]);
  return (
    <form
      className="requests-answer-form"
      onSubmit={(e) => {
        e.preventDefault();
        setConfirm(true);
      }}
    >
      <label>
        {t("Statut")}
        <NativeSelect
          value={status}
          onChange={(e) => {
            if (isOneOf(REQUEST_STATUS_KEYS, e.target.value)) setStatus(e.target.value);
          }}
        >
          {REQUEST_STATUSES.map((s) => (
            <option key={s.key} value={s.key}>
              {t(s.label)}
            </option>
          ))}
        </NativeSelect>
      </label>
      <label>
        {t("Réponse")}
        <Textarea
          rows={2}
          maxLength={2000}
          required={status === "answered"}
          value={answer}
          onChange={(e) => setAnswer(e.target.value)}
        />
      </label>
      <Button variant="secondary" disabled={busy} aria-describedby={error ? `erreur-${r.key}` : undefined}>
        {t("Répondre")}<span className="sr-only"> {r.who} · {r.title || r.quoteTitle || t(r.kindLabel)}</span>
      </Button>
      {error && (
        <p id={`erreur-${r.key}`} className="error" role="alert">
          {t(error)}
        </p>
      )}
      {confirm && (
        <ConfirmDialog
          title={t("Envoyer la réponse ?")}
          confirmLabel={t("Envoyer la réponse")}
          busy={busy}
          onClose={() => setConfirm(false)}
          onConfirm={() =>
            f.submit(
              { intent: "answer", id: String(r.id), status, answer },
              { method: "post", action: "/app/demandes" },
            )
          }
        >
          <p>{t("L'architecte reçoit la réponse par e-mail.")}</p>
        </ConfirmDialog>
      )}
    </form>
  );
}
