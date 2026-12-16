import { formatList, INTL, type Lang } from "../../i18n/core";
import { useEffect, useRef, useState } from "react";
import { useFetcher } from "react-router";
import type { ActiveShare } from "../../services/share.server";
import { useT } from "../../i18n/react";
import { Modal } from "./Modal";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { useToast } from "../ui/Toast";
import { RadioGroup, RadioGroupItem } from "~/components/ui/radio-group";
import { Button } from "~/components/ui/button";
import { Textarea } from "~/components/ui/textarea";
import { Input } from "~/components/ui/input";

const day = (lang: Lang, iso: string) =>
  new Date(iso).toLocaleDateString(INTL[lang], {
    day: "numeric",
    month: "long",
    timeZone: "Europe/Brussels",
  });

/** État du lien client, sur une ligne, sous le titre du devis. */
export function ShareStatus({ share }: { share: ActiveShare | null }) {
  const { t, lang } = useT();
  if (!share) return null;
  const text = share.replaced
    ? t("Lien R{n} fermé", { n: share.publishedNumber ?? 1 })
    : share.expired
      ? t("Lien expiré")
      : [
          t("Lien R{n}", { n: share.publishedNumber ?? 1 }),
          share.mailedAt
            ? t("envoyé le {v1}", { v1: day(lang, share.mailedAt) })
            : share.copiedAt
              ? t("copié le {v1}", { v1: day(lang, share.copiedAt) })
              : t("pas encore envoyé"),
          share.views
            ? t("ouvert {views} fois", { views: share.views })
            : t("pas encore ouvert"),
        ].join(" · ");
  return <small className="share-status">{text}</small>;
}

type Mode = "email" | "link" | "pdf";
/** Champs envoyés pour créer le lien ; `replace` ferme le lien actif. */
type ShareFields = { intent: "share"; version: number; replace?: "1" };

type Preview = { to?: string; subject?: string; html?: string; error?: string };

/**
 * « Partager » (constat 2, audit du 15/12/2026) : une fenêtre, trois façons
 * de remettre la version figée. L'e-mail montre l'objet et le corps rendus par
 * le gabarit de l'envoi réel. Envoyer ou copier le lien marque la version
 * envoyée ; « Marquer comme envoyé » sert au PDF remis hors de l'outil.
 */
export function ShareDialog({
  quoteId,
  version,
  publishedNumber,
  amount,
  share,
  sentAt,
  clientName,
  clientEmail,
  missing = [],
  onComplete,
  onEditClient,
  onDownload,
  onMarkSent,
  onClose,
}: {
  quoteId: number;
  version: number;
  publishedNumber: number | null;
  /** Montant de la version, déjà mis en forme (« 1 219,68 € TVAC »). */
  amount: string;
  share: ActiveShare | null;
  /** Envoi déclaré de cette version, s'il y en a un. */
  sentAt: string | null;
  clientName: string;
  clientEmail: string;
  /** Conditions essentielles manquantes : accord de principe seulement. */
  missing?: string[];
  onComplete?: () => void;
  onEditClient: () => void;
  onDownload: () => void;
  onMarkSent: () => void;
  onClose: () => void;
}) {
  const { t, tx, lang } = useT();
  const toast = useToast();
  const link = useFetcher<{ ok?: string; error?: string; shareUrl?: string }>();
  const mail = useFetcher<{
    error?: string;
    reason?: string;
    sentTo?: string;
    shareUrl?: string;
  }>();
  const mark = useFetcher();
  const [mode, setMode] = useState<Mode>(clientEmail ? "email" : "link");
  const [message, setMessage] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirm, setConfirm] = useState<"replace" | "unshare" | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const n = publishedNumber ?? 1;
  const live = share && !share.expired && !share.replaced ? share : null;
  const url = link.data?.shareUrl ?? mail.data?.shareUrl;

  // Aperçu de l'e-mail, relu quand le mot change.
  useEffect(() => {
    if (mode !== "email") return;
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      const q = new URLSearchParams({ version: String(version), message });
      // SAFETY: la route « partage » répond par un Preview, erreur comprise.
      fetch(`/app/quotes/${quoteId}/partage?${q}`, { signal: ctrl.signal })
        .then((r) => r.json() as Promise<Preview>)
        .then(setPreview)
        .catch(() => {
          if (!ctrl.signal.aborted) setPreview({ error: t("Aperçu indisponible.") });
        });
    }, 400);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [mode, message, quoteId, version]);

  // E-mail parti : la fenêtre se ferme, un message le confirme. Lien créé
  // mais e-mail refusé : le lien s'affiche, à copier.
  useEffect(() => {
    if (mail.state !== "idle" || !mail.data) return;
    if (mail.data.shareUrl) setMode("link");
    if (!mail.data.sentTo) return;
    toast(t("Proposition envoyée à {to}.", { to: mail.data.sentTo }));
    onClose();
  }, [mail.state, mail.data]);
  const mailError =
    mail.state === "idle" && mail.data?.error
      ? t(mail.data.error, { reason: t(mail.data.reason ?? "") })
      : "";

  const copy = async () => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      input.current?.select();
    }
    mark.submit({ intent: "share-copied", version }, { method: "post" });
  };
  const linkBusy = link.state !== "idle";
  const sending = mail.state !== "idle";
  const createLink = (replace: boolean) => {
    const fields: ShareFields = { intent: "share", version };
    if (replace) fields.replace = "1";
    link.submit(fields, { method: "post" });
  };

  const tab = (m: Mode, label: string) => (
    <label className={`share-dialog-tab${mode === m ? " is-on" : ""}`}>
      <RadioGroupItem value={m} />
      {label}
    </label>
  );

  return (
    <Modal title={t("Partager la R{n}", { n })} wide onClose={onClose}>
      <p className="share-dialog-recap">
        {tx("{client} · R{n} · {amount}", { client: clientName, n, amount })}
      </p>
      <RadioGroup
        className="share-dialog-tabs flex flex-wrap gap-1.5"
        aria-label={t("Façon de partager")}
        name="share-mode"
        value={mode}
        onValueChange={(value) => {
          if (value === "email" || value === "link" || value === "pdf") setMode(value);
        }}
      >
        {tab("email", t("E-mail"))}
        {tab("link", t("Lien"))}
        {tab("pdf", t("PDF remis à la main"))}
      </RadioGroup>
      {missing.length > 0 && mode !== "pdf" && (
        <p className="notice">
          {tx("Accord de principe seulement : précisez {v1}. {v2}", {
            v1: formatList("fr", missing),
            v2: onComplete && (
              <Button variant="link" type="button" onClick={onComplete}>
                {t("Compléter")}
              </Button>
            ),
          })}
        </p>
      )}

      {mode === "email" && (
        <div className="share-dialog-body">
          {clientEmail ? (
            <p>{tx("À : {gras}", { gras: <strong>{clientEmail}</strong> })}</p>
          ) : (
            <p className="notice">
              {t("Le client n’a pas d’e-mail.")}{" "}
              <Button variant="link" type="button" onClick={onEditClient}>
                {t("Ajouter son e-mail")}
              </Button>
            </p>
          )}
          {live && (
            <p className="muted">
              {t("Un nouveau lien part ; celui de la R{n} se ferme.", { n: live.publishedNumber ?? 1 })}
            </p>
          )}
          <label>
            {t("Votre mot (facultatif)")}
            <Textarea
              rows={3}
              maxLength={2000}
              value={message}
              onChange={(e) => setMessage(e.currentTarget.value)}
            />
          </label>
          <div className="share-dialog-preview" aria-label={t("Aperçu de l’e-mail")}>
            {preview?.error ? (
              <p className="muted">{t(preview.error)}</p>
            ) : (
              <>
                <p>
                  {tx("Objet : {gras}", { gras: <strong>{preview?.subject ?? "…"}</strong> })}
                </p>
                {preview?.html && (
                  <iframe
                    title={t("Aperçu de l’e-mail")}
                    sandbox=""
                    srcDoc={preview.html}
                    className="share-dialog-frame"
                  />
                )}
              </>
            )}
          </div>
          {mailError && (
            <p role="alert" className="error">
              {mailError}
            </p>
          )}
        </div>
      )}

      {mode === "link" && (
        <div className="share-dialog-body">
          {url ? (
            <>
              <div className="share-dialog-url">
                <Input
                  ref={input}
                  readOnly
                  value={url}
                  aria-label={t("Lien de la proposition")}
                  onFocus={(e) => e.currentTarget.select()}
                  onCopy={() => mark.submit({ intent: "share-copied", version }, { method: "post" })}
                />
              </div>
              {mailError && (
                <p role="alert" className="error">
                  {mailError}
                </p>
              )}
              {copied && <p className="muted">{t("Copié. La R{n} est marquée envoyée.", { n })}</p>}
            </>
          ) : live ? (
            <p>
              {tx("Lien de la R{n} actif jusqu’au {v1} · {v2}", {
                n: live.publishedNumber ?? 1,
                v1: day(lang, live.expiresAt),
                v2: live.views
                  ? t("ouvert {views} fois", { views: live.views })
                  : t("pas encore ouvert"),
              })}
            </p>
          ) : (
            <p className="muted">
              {t("Un lien privé, sans compte : {client} ouvre la R{n} et peut l’accepter en ligne.", { client: clientName, n })}
            </p>
          )}
          {!linkBusy && link.data?.error && (
            <p role="alert" className="error">
              {t(link.data.error)}
            </p>
          )}
        </div>
      )}

      {mode === "pdf" && (
        <div className="share-dialog-body">
          <p className="muted">
            {sentAt
              ? t("R{n} marquée envoyée le {v1}.", { n, v1: day(lang, sentAt) })
              : t("Vous avez remis le PDF autrement ? Marquez la R{n} envoyée pour suivre la réponse.", { n })}
          </p>
        </div>
      )}

      <footer className="modal-actions">
        {mode === "link" && live && !url && (
          <Button variant="link" type="button" onClick={() => setConfirm("unshare")}>
            {t("Retirer le lien")}
          </Button>
        )}
        {mode === "pdf" && (
          <Button variant="secondary" type="button" onClick={onDownload}>
            {t("Télécharger le PDF")}
          </Button>
        )}
        {mode === "email" && (
          <Button
            type="button"
            disabled={!clientEmail || sending}
            aria-busy={sending || undefined}
            onClick={() =>
              mail.submit({ intent: "share-send", version, message }, { method: "post" })
            }
          >
            {sending ? t("Envoi…") : t("Envoyer")}
          </Button>
        )}
        {mode === "link" &&
          (url ? (
            <Button type="button" onClick={copy}>
              {copied ? t("Copié") : t("Copier le lien")}
            </Button>
          ) : live ? (
            <Button
              type="button"
              disabled={linkBusy}
              onClick={() => setConfirm("replace")}
            >
              {t("Remplacer le lien")}
            </Button>
          ) : (
            <Button
              type="button"
              disabled={linkBusy}
              aria-busy={linkBusy || undefined}
              onClick={() => createLink(false)}
            >
              {linkBusy ? t("Création du lien…") : t("Créer le lien")}
            </Button>
          ))}
        {mode === "pdf" && !sentAt && (
          <Button
            type="button"
            onClick={() => {
              onMarkSent();
              onClose();
            }}
          >
            {t("Marquer comme envoyé")}
          </Button>
        )}
      </footer>

      {confirm === "replace" && live && (
        <ConfirmDialog
          title={t("Remplacer le lien ?")}
          confirmLabel={t("Remplacer le lien")}
          busy={linkBusy}
          onClose={() => setConfirm(null)}
          onConfirm={() => {
            createLink(true);
            setConfirm(null);
          }}
        >
          <p>
            {live.views
              ? t("{client} a ouvert ce lien {views} fois. Il se ferme : envoyez-lui le nouveau.", { client: clientName, views: live.views })
              : t("Le lien actuel se ferme : envoyez le nouveau à {client}.", { client: clientName })}
          </p>
        </ConfirmDialog>
      )}
      {confirm === "unshare" && (
        <UnshareConfirm
          clientName={clientName}
          onClose={() => setConfirm(null)}
          onDone={onClose}
        />
      )}
    </Modal>
  );
}

/**
 * « Retirer le lien » : le client ne peut plus ouvrir la proposition. Même
 * fenêtre depuis « Partager » et depuis l'avis d'un lien d'une ancienne version.
 */
export function UnshareConfirm({
  clientName,
  onClose,
  onDone,
}: {
  clientName: string;
  onClose: () => void;
  onDone?: () => void;
}) {
  const { t } = useT();
  const toast = useToast();
  const f = useFetcher<{ ok?: string; error?: string }>();
  const busy = f.state !== "idle";
  useEffect(() => {
    if (f.state !== "idle" || !f.data) return;
    if (f.data.error) return;
    toast(t("Lien retiré."));
    onClose();
    onDone?.();
  }, [f.state, f.data]);
  return (
    <ConfirmDialog
      title={t("Retirer le lien ?")}
      confirmLabel={t("Retirer le lien")}
      danger
      busy={busy}
      onClose={onClose}
      onConfirm={() => f.submit({ intent: "unshare" }, { method: "post" })}
    >
      <p>{t("{client} ne pourra plus ouvrir la proposition ni l’accepter.", { client: clientName })}</p>
      {f.data?.error && (
        <p role="alert" className="error">
          {t(f.data.error)}
        </p>
      )}
    </ConfirmDialog>
  );
}
