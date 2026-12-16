import { Disclosure } from "../Disclosure";
import { useState } from "react";
import { INTL, type Lang } from "../../i18n/core";
import { money } from "../../domain/format";
import type { QuoteState } from "../../domain/quote";
import { feedbackChanges } from "../../domain/feedback";
import type { QuoteFeedbackView } from "../../services/feedback.server";
import { useT } from "../../i18n/react";
import { LIBELLES } from "../../i18n/libelles";
import { Modal } from "../ui/LazyDialogs";
import { Button } from "~/components/ui/button";

const when = (lang: Lang, iso: string) =>
  new Date(iso).toLocaleString(INTL[lang], {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "Europe/Brussels",
  });

function FeedbackItem({
  fb,
  apply,
  disabled,
  onPreview,
}: {
  fb: QuoteFeedbackView;
  apply: boolean;
  disabled: boolean;
  onPreview: (fb: QuoteFeedbackView) => void;
}) {
  const { t, tx, lang } = useT();
  return (
    <article className="feedback-item">
      <div className="decision-head">
        <strong>
          {tx("{name} a envoyé ses choix et remarques{v1}", { name: fb.name, v1: fb.revision && t(" sur la version R{revision}", { revision: fb.revision }) })}
        </strong>
        <span className="muted">
          {tx("Le {v1}{v2}", { v1: when(lang, fb.createdAt), v2: fb.gross > 0 && t(" · {v1} TVAC selon ses choix", { v1: money(fb.gross) }) })}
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
      {fb.applied ? (
        <p className="muted">{t("Choix repris dans le devis.")}</p>
      ) : (
        apply &&
        fb.changes.length > 0 && (
          <Button variant="secondary" type="button" disabled={disabled} onClick={() => onPreview(fb)}>
            {t("Reprendre ses choix dans le devis")}
          </Button>
        )
      )}
    </article>
  );
}

/**
 * Choix et remarques du client envoyés depuis le lien sans accepter
 * (Cyril, 02/12/2026). Constat 32 : « Reprendre ses choix » montre d'abord ce
 * qui change dans le brouillon actuel, puis applique ; le retour est alors
 * marqué « repris » et le bouton s'en va.
 */
export function FeedbackPanel({
  feedbacks,
  state,
  disabled,
  onApply,
}: {
  feedbacks: QuoteFeedbackView[];
  /** Brouillon actuel : la comparaison se fait avec lui. */
  state: QuoteState;
  disabled: boolean;
  onApply: (fb: QuoteFeedbackView) => void;
}) {
  const { t, tx } = useT();
  const [preview, setPreview] = useState<QuoteFeedbackView | null>(null);
  const [last, ...older] = feedbacks;
  const changes = preview ? feedbackChanges(state, preview.choices) : [];
  return (
    <section
      className={`decision-panel feedback-panel${last.current && !last.applied ? " is-new" : ""}`}
      aria-label={t("Retours du client")}
    >
      <FeedbackItem fb={last} apply disabled={disabled} onPreview={setPreview} />
      {older.length > 0 && (
        <Disclosure
          className="feedback-older"
          title={older.length > 1
            ? tx("{length} retours précédents", { length: older.length })
            : tx("{length} retour précédent", { length: older.length })}
        >
          {older.map((fb) => (
            <FeedbackItem key={fb.id} fb={fb} apply={false} disabled={disabled} onPreview={setPreview} />
          ))}
        </Disclosure>
      )}
      {preview && (
        <Modal
          title={t("Reprendre les choix de {name}", { name: preview.name })}
          onClose={() => setPreview(null)}
        >
          {changes.length ? (
            <ul className="feedback-preview">
              {changes.map((c) => (
                <li key={c.kind === "alternative" ? `a:${c.from}:${c.to}` : `o:${c.name}`}>
                  {c.kind === "alternative"
                    ? t("{to} retenu à la place de {from}", { to: c.to, from: c.from })
                    : c.included
                      ? t("Option ajoutée : {name}", { name: c.name })
                      : t("Option retirée : {name}", { name: c.name })}
                </li>
              ))}
            </ul>
          ) : (
            <p>{t("Le devis contient déjà ses choix.")}</p>
          )}
          <div className="modal-actions">
            <Button variant="secondary" type="button" onClick={() => setPreview(null)}>
              {t(LIBELLES.annuler)}
            </Button>
            <Button
              type="button"
              onClick={() => {
                onApply(preview);
                setPreview(null);
              }}
            >
              {changes.length ? t("Reprendre ces choix") : t("Marquer comme repris")}
            </Button>
          </div>
        </Modal>
      )}
    </section>
  );
}
