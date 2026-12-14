import { screenIntl } from "../../i18n/core";
import { useFetcher } from "react-router";
import { money } from "../../domain/format";
import type { QuoteFeedbackView } from "../../services/feedback.server";
import { useT } from "../../i18n/react";
import { Input } from "~/components/ui/input";
import { Button } from "~/components/ui/button";

const when = (iso: string) =>
  new Date(iso).toLocaleString(screenIntl(), {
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
  const { t, tx } = useT();
  const f = useFetcher<{ ok?: string; error?: string }>();
  const [last, ...older] = feedbacks;
  const Item = ({ fb, apply }: { fb: QuoteFeedbackView; apply: boolean }) => {
  const { t, tx } = useT();
  return (
    <article className="feedback-item">
      <div className="decision-head">
        <strong>
          {tx("{name} a envoyé ses choix et remarques{v1}", { name: fb.name, v1: fb.revision && t(" sur la révision R{revision}", { revision: fb.revision }) })}
        </strong>
        <span className="muted">
          {tx("Le {v1}{v2}", { v1: when(fb.createdAt), v2: fb.gross > 0 && t(" · {v1} TVAC selon ses choix", { v1: money(fb.gross) }) })}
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
      ) : fb.choosable ? (
        <p className="muted">{t("Garde la composition proposée.")}</p>
      ) : null}
      {apply && fb.changes.length > 0 && (
        <f.Form method="post">
          <Input type="hidden" name="version" value={version} />
          <Input type="hidden" name="feedback" value={fb.id} />
          <Button
            variant="primary"
            name="intent"
            value="apply-feedback"
            disabled={disabled || f.state !== "idle"}
            title={disabled ? t("Enregistrez d’abord vos modifications.") : undefined}
          >
            {f.state !== "idle" ? t("Reprise…") : t("Reprendre ses choix dans le devis")}
          </Button>
        </f.Form>
      )}
    </article>
  );
};
  return (
    <section
      className={`decision-panel feedback-panel${last.current ? " is-new" : ""}`}
      aria-label={t("Retours du client")}
    >
      <Item fb={last} apply />
      {last.current && (
        <p className="muted">
          {t("Ajustez le devis, préparez le PDF, puis créez un nouveau lien.")}
        </p>
      )}
      {older.length > 0 && (
        <details className="feedback-older">
          <summary>
            {(older.length > 1 ? tx("{length} retours précédents", { length: older.length }) : tx("{length} retour précédent", { length: older.length }))}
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
