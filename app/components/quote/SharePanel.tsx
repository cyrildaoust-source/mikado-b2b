import { screenIntl } from "../../i18n/core";
import { useEffect, useRef, useState } from "react";
import { liste } from "../../lib/liste";
import { useFetcher } from "react-router";
import type { ActiveShare } from "../../services/share.server";
import { useT } from "../../i18n/react";

const day = (iso: string) =>
  new Date(iso).toLocaleDateString(screenIntl(), {
    day: "numeric",
    month: "long",
    timeZone: "Europe/Brussels",
  });

/**
 * Lien en ligne de la révision prête. Le lien complet n'est affiché qu'une fois,
 * juste après sa création ; ensuite on peut le remplacer ou le retirer.
 */
export function SharePanel({
  version,
  publishedNumber,
  share,
  disabled,
  missing = [],
  onComplete,
  clientEmail = "",
}: {
  /** E-mail du client sur la version partagée : « Envoyer à mon client ». */
  clientEmail?: string;
  /** Ouvre les conditions du devis sur ce qui manque. */
  onComplete?: () => void;
  /** Conditions essentielles manquantes : le client ne pourra donner qu'un accord de principe. */
  missing?: string[];
  version: number;
  publishedNumber: number | null;
  share: ActiveShare | null;
  disabled?: boolean;
}) {
  const { t, tx } = useT();
  const f = useFetcher<{ ok?: string; error?: string; shareUrl?: string }>();
  const mark = useFetcher();
  // Audit architecte du 12/12/2026 : le lien part par e-mail au nom du bureau.
  const mail = useFetcher<{ ok?: string; error?: string; sentTo?: string }>();
  const [message, setMessage] = useState("");
  const [copied, setCopied] = useState(false);
  // Constat 21 : remplacer un lien vivant se confirme d'abord.
  const [confirming, setConfirming] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const busy = f.state !== "idle";
  // Action en cours, lue dans la requête du fetcher : le bouton déclenché dit
  // ce qui se passe, les autres restent bloqués (pas de double envoi).
  const pending = busy ? String(f.formData?.get("intent") ?? "") : "";
  const url = f.data?.shareUrl;
  useEffect(() => {
    setCopied(false);
    setConfirming(false);
  }, [url]);
  const noteCopied = () =>
    mark.submit({ intent: "share-copied", version }, { method: "post" });
  const copy = async () => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      input.current?.select();
    }
    noteCopied();
  };
  const live = share && !share.expired && !share.replaced;
  const older = live && share.version !== version;
  // Audit du 12/12 : figer une nouvelle révision ferme le lien de l'ancienne.
  const replaced = share?.replaced ? share : null;
  return (
    <section className="share-panel" aria-label={t("Proposition en ligne")}>
      <div className="share-head">
        <strong>{t("Proposition en ligne")}</strong>
        {live ? (
          <span className="muted">
            {tx("Lien actif · R{publishedNumber} · valable jusqu’au {v1} à 23 h 59 · {v2} · {v3}", { publishedNumber: share.publishedNumber, v1: day(share.expiresAt), v2: share.mailedAt ? t("envoyé par e-mail le {v1}", { v1: day(share.mailedAt) }) : share.copiedAt ? t("copié le {v1}", { v1: day(share.copiedAt) }) : t("pas encore envoyé ni copié"), v3: share.views
              ? t("lien ouvert {views} fois, la dernière le {v2} (lecteur non vérifié)", { views: share.views, v2: day(share.lastViewedAt!) })
              : t("pas encore ouvert") })}
          </span>
        ) : replaced ? (
          <span className="muted">
            {tx("Le lien de R{publishedNumber} est fermé : votre client y lit que la proposition a été remplacée.", { publishedNumber: replaced.publishedNumber })}
          </span>
        ) : share?.expired ? (
          <span className="muted">{t("Le dernier lien a expiré.")}</span>
        ) : (
          <span className="muted">
            {t("Un lien privé pour votre client, sans compte.")}
          </span>
        )}
      </div>
      {missing.length > 0 && (
        <p className="notice">
          {tx("Votre client ne pourra donner qu'un accord de principe : précisez {v1} pour qu'il puisse accepter ferme. {v2}", { v1: liste(missing), v2: onComplete && (
            <button type="button" className="text-button" onClick={onComplete}>
              {t("Compléter")}
            </button>
          ) })}
        </p>
      )}
      {older && (
        <p className="notice">
          {tx("Le lien montre encore R{publishedNumber}. Créez un nouveau lien pour partager R{publishedNumber1} ; l’ancien cessera de fonctionner.", { publishedNumber: share.publishedNumber, publishedNumber1: publishedNumber })}
        </p>
      )}
      {replaced && !url && replaced.publishedNumber !== publishedNumber && (
        <p className="notice">
          {tx("Créez le lien de R{publishedNumber} et envoyez-le à votre client : il ne peut plus accepter R{publishedNumber1}.", { publishedNumber, publishedNumber1: replaced.publishedNumber })}
        </p>
      )}
      {live && !url && !share.copiedAt && !share.mailedAt && !share.views && (
        <p className="notice">
          {t("Ce lien n’a été ni copié ni ouvert. Il ne peut plus être affiché : si vous ne l’avez pas envoyé, remplacez-le, votre client n’a rien reçu.")}
        </p>
      )}
      {url && (
        <div className="share-url">
          <input
            ref={input}
            readOnly
            value={url}
            aria-label={t("Lien de la proposition")}
            onFocus={(e) => e.currentTarget.select()}
            onCopy={noteCopied}
          />
          <button type="button" className="primary" onClick={copy}>
            {copied ? t("Copié") : t("Copier le lien")}
          </button>
        </div>
      )}
      {url && !mail.data?.sentTo && (
        <mail.Form method="post" className="share-mail">
          <input type="hidden" name="version" value={version} />
          <input type="hidden" name="url" value={url} />
          <label>
            {t("Message pour votre client (facultatif)")}
            <textarea
              name="message"
              rows={3}
              maxLength={2000}
              value={message}
              onChange={(e) => setMessage(e.currentTarget.value)}
            />
          </label>
          <button
            name="intent"
            value="share-email"
            className="primary"
            disabled={disabled || mail.state !== "idle" || !clientEmail}
            aria-busy={mail.state !== "idle" || undefined}
          >
            {mail.state !== "idle"
              ? t("Envoi…")
              : clientEmail
                ? t("Envoyer à {clientEmail}", { clientEmail })
                : t("Envoyer à mon client")}
          </button>
          {!clientEmail && (
            <p className="muted">
              {t("Ajoutez l'e-mail du client dans « Client et conditions » pour l'envoyer d'ici, ou copiez le lien.")}
            </p>
          )}
          <p className="muted">
            {t("L'e-mail part au nom de votre bureau ; sa réponse arrive chez vous.")}
          </p>
        </mail.Form>
      )}
      {mail.state === "idle" && mail.data?.error && (
        <p role="alert" className="error">
          {mail.data.error}
        </p>
      )}
      {mail.state === "idle" && mail.data?.ok && (
        <p role="status" className="success">
          {mail.data.ok}
        </p>
      )}
      {!busy && f.data?.error && (
        <p role="alert" className="error">
          {f.data.error}
        </p>
      )}
      {!busy && f.data?.ok && (
        <p role="status" className="success">
          {f.data.ok}
        </p>
      )}
      {confirming && live ? (
        <f.Form method="post" className="share-confirm" role="group" aria-label={t("Remplacer le lien")}>
          <input type="hidden" name="version" value={version} />
          <input type="hidden" name="replace" value="1" />
          <p className="notice">
            {tx("{v1}Le remplacer l’arrête aussitôt : il faudra envoyer le nouveau lien à votre client.", { v1: share.views
              ? t("Votre client a déjà ouvert ce lien {views} fois. ", { views: share.views })
              : share.mailedAt
                ? t("Ce lien a été envoyé par e-mail à votre client. ")
                : share.copiedAt
                ? t("Ce lien a été copié, il a peut-être été envoyé. ")
                : "" })}
          </p>
          <div className="share-actions">
            <button
              name="intent"
              value="share"
              className="primary"
              disabled={disabled || busy}
              aria-busy={pending === "share" || undefined}
            >
              {pending === "share" ? t("Remplacement du lien…") : t("Confirmer le remplacement")}
            </button>
            <button
              type="button"
              className="text-button"
              disabled={busy}
              onClick={() => setConfirming(false)}
            >
              {t("Garder le lien actuel")}
            </button>
          </div>
        </f.Form>
      ) : (
        <f.Form method="post" className="share-actions">
          <input type="hidden" name="version" value={version} />
          {live ? (
            <button
              type="button"
              disabled={disabled || busy}
              onClick={() => setConfirming(true)}
            >
              {t("Remplacer le lien")}
            </button>
          ) : (
            <button
              name="intent"
              value="share"
              disabled={disabled || busy}
              aria-busy={pending === "share" || undefined}
              className="primary"
            >
              {pending === "share" ? t("Création du lien…") : t("Créer le lien")}
            </button>
          )}
          {live && (
            <button
              name="intent"
              value="unshare"
              className="text-button"
              disabled={disabled || busy}
              aria-busy={pending === "unshare" || undefined}
            >
              {pending === "unshare" ? t("Retrait du lien…") : t("Retirer le lien")}
            </button>
          )}
        </f.Form>
      )}
    </section>
  );
}
