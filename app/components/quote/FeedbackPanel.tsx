import { useFetcher } from "react-router";
import { money } from "../../domain/quote";
import type { QuoteFeedbackView } from "../../services/feedback.server";

const when = (iso: string) =>
  new Date(iso).toLocaleString("fr-BE", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "Europe/Brussels",
  });

/**
 * Choix et remarques du client envoyés depuis le lien sans accepter
 * (Cyril, 02/12/2026). L'architecte reprend ses choix d'un clic, ajuste,
 * puis prépare le PDF d'une nouvelle version et renvoie le lien.
 */
export function FeedbackPanel({
  feedbacks,
  version,
  disabled,
}: {
  feedbacks: QuoteFeedbackView[];
  version: number;
  disabled: boolean;
}) {
  const f = useFetcher<{ ok?: string; error?: string }>();
  const [last, ...older] = feedbacks;
  const Item = ({ fb, apply }: { fb: QuoteFeedbackView; apply: boolean }) => (
    <article className="feedback-item">
      <div className="decision-head">
        <strong>
          {fb.name} a envoyé ses choix et remarques
          {fb.revision && ` sur la révision R${fb.revision}`}
        </strong>
        <span className="muted">
          Le {when(fb.createdAt)}
          {fb.gross > 0 && ` · ${money(fb.gross)} TVAC selon ses choix`}
        </span>
      </div>
      {fb.message && (
        <blockquote className="decision-remark">{fb.message}</blockquote>
      )}
      {fb.changes.length ? (
        <ul className="feedback-changes">
          {fb.changes.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
      ) : (
        <p className="muted">Garde la composition proposée.</p>
      )}
      {apply && fb.changes.length > 0 && (
        <f.Form method="post">
          <input type="hidden" name="version" value={version} />
          <input type="hidden" name="feedback" value={fb.id} />
          <button
            className="primary"
            name="intent"
            value="apply-feedback"
            disabled={disabled || f.state !== "idle"}
            title={disabled ? "Enregistrez d’abord vos modifications." : undefined}
          >
            {f.state !== "idle" ? "Reprise…" : "Reprendre ses choix dans le devis"}
          </button>
        </f.Form>
      )}
    </article>
  );
  return (
    <section
      className={`decision-panel feedback-panel${last.current ? " is-new" : ""}`}
      aria-label="Retours du client"
    >
      <Item fb={last} apply />
      {last.current && (
        <p className="muted">
          Ajustez le devis, préparez le PDF puis créez un nouveau lien : le
          client reçoit la nouvelle version, l’ancien lien est retiré.
        </p>
      )}
      {older.length > 0 && (
        <details className="feedback-older">
          <summary>
            {older.length} retour{older.length > 1 ? "s" : ""} précédent
            {older.length > 1 ? "s" : ""}
          </summary>
          {older.map((fb) => (
            <Item key={fb.id} fb={fb} apply={false} />
          ))}
        </details>
      )}
      {f.data?.error && (
        <p role="alert" className="error">
          {f.data.error}
        </p>
      )}
      {f.data?.ok && (
        <p role="status" className="success">
          {f.data.ok}
        </p>
      )}
    </section>
  );
}
