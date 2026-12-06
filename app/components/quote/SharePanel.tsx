import { useEffect, useRef, useState } from "react";
import { useFetcher } from "react-router";
import type { ActiveShare } from "../../services/share.server";

const day = (iso: string) =>
  new Date(iso).toLocaleDateString("fr-BE", {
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
}: {
  /** Conditions essentielles manquantes : le client ne pourra donner qu'un accord de principe. */
  missing?: string[];
  version: number;
  publishedNumber: number | null;
  share: ActiveShare | null;
  disabled?: boolean;
}) {
  const f = useFetcher<{ ok?: string; error?: string; shareUrl?: string }>();
  const [copied, setCopied] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const busy = f.state !== "idle";
  // Action en cours, lue dans la requête du fetcher : le bouton déclenché dit
  // ce qui se passe, les autres restent bloqués (pas de double envoi).
  const pending = busy ? String(f.formData?.get("intent") ?? "") : "";
  const url = f.data?.shareUrl;
  useEffect(() => setCopied(false), [url]);
  const copy = async () => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      input.current?.select();
    }
  };
  const live = share && !share.expired;
  const older = live && share.version !== version;
  return (
    <section className="share-panel" aria-label="Proposition en ligne">
      <div className="share-head">
        <strong>Proposition en ligne</strong>
        {live ? (
          <span className="muted">
            Lien actif · R{share.publishedNumber} · valable jusqu’au{" "}
            {day(share.expiresAt)} à 23 h 59 ·{" "}
            {share.views
              ? `ouvert ${share.views} fois, la dernière le ${day(share.lastViewedAt!)}`
              : "pas encore ouvert"}
          </span>
        ) : share?.expired ? (
          <span className="muted">Le dernier lien a expiré.</span>
        ) : (
          <span className="muted">
            Un lien privé pour votre client, sans compte.
          </span>
        )}
      </div>
      {missing.length > 0 && (
        <p className="notice">
          Votre client ne pourra donner qu'un accord de principe : précisez{" "}
          {missing.join(", ")} pour qu'il puisse accepter ferme.
        </p>
      )}
      {older && (
        <p className="notice">
          Le lien montre encore R{share.publishedNumber}. Créez un nouveau lien
          pour partager R{publishedNumber} ; l’ancien cessera de fonctionner.
        </p>
      )}
      {url && (
        <div className="share-url">
          <input
            ref={input}
            readOnly
            value={url}
            aria-label="Lien de la proposition"
            onFocus={(e) => e.currentTarget.select()}
          />
          <button type="button" className="primary" onClick={copy}>
            {copied ? "Copié" : "Copier le lien"}
          </button>
        </div>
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
      <f.Form method="post" className="share-actions">
        <input type="hidden" name="version" value={version} />
        <button
          name="intent"
          value="share"
          disabled={disabled || busy}
          aria-busy={pending === "share" || undefined}
          className={live ? undefined : "primary"}
        >
          {pending === "share"
            ? live
              ? "Remplacement du lien…"
              : "Création du lien…"
            : live
              ? "Remplacer le lien"
              : "Créer le lien"}
        </button>
        {live && (
          <button
            name="intent"
            value="unshare"
            className="text-button"
            disabled={disabled || busy}
            aria-busy={pending === "unshare" || undefined}
          >
            {pending === "unshare" ? "Retrait du lien…" : "Retirer le lien"}
          </button>
        )}
      </f.Form>
    </section>
  );
}
