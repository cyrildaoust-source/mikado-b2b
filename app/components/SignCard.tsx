import type { ReactNode } from "react";
import { useT } from "../i18n/react";

/**
 * Carte de signature (Cyril, 14/12/2026, d'après la référence qu'il a
 * partagée) : à gauche un aperçu du document avec sa ligne de signature, à
 * droite le titre, qui signe, l'avancement « 1 sur 2 » (le client, puis le
 * bureau qui contresigne) et une seule action. La signature se dessine sur
 * l'aperçu quand le client a signé.
 */
export function SignCard({
  title,
  subtitle,
  from,
  signer,
  clientSigned,
  sellerSigned,
  fresh = false,
  children,
}: {
  title: string;
  subtitle: string;
  from: string;
  /** Nom tracé sur la ligne de signature, une fois signé. */
  signer?: string | null;
  clientSigned: boolean;
  sellerSigned: boolean;
  /** Signature toute neuve : elle se dessine ; sinon elle est déjà là. */
  fresh?: boolean;
  children?: ReactNode;
}) {
  const { t } = useT();
  const done = Number(clientSigned) + Number(sellerSigned);
  const initials =
    from
      .split(/[\s&,-]+/)
      .filter((w) => /^[A-Za-zÀ-ÿ]/.test(w))
      .slice(0, 2)
      .map((w) => w[0]!.toUpperCase())
      .join("") || "M";
  return (
    <div
      className={`sign-card${clientSigned ? " is-signed" : ""}${fresh ? " is-fresh" : ""}`}
    >
      <div className="sign-doc" aria-hidden="true">
        <span className="sign-doc-title">{t("Proposition")}</span>
        <span className="sign-doc-line" />
        <span className="sign-doc-line" />
        <span className="sign-doc-line is-short" />
        <span className="sign-doc-line" />
        <span className="sign-doc-sign">
          {clientSigned && signer ? (
            <svg viewBox="0 0 160 40" className="sign-doc-ink">
              <text
                x="4"
                y="29"
                // Un nom long est resserré pour tenir sur la ligne de signature.
                {...(signer.length > 18 ? { textLength: 152, lengthAdjust: "spacingAndGlyphs" } : {})}
              >
                {signer}
              </text>
            </svg>
          ) : (
            <span className="sign-doc-cross">×</span>
          )}
        </span>
      </div>
      <div className="sign-info">
        <div className="sign-people">
          <span className={`sign-avatar is-you${clientSigned ? " is-done" : ""}`}>
            {t("Vous")}
          </span>
          <span className={`sign-avatar${sellerSigned ? " is-done" : ""}`} title={from}>
            {initials}
          </span>
        </div>
        <strong className="sign-title">{title}</strong>
        <span className="sign-sub">{subtitle}</span>
        <div className="sign-progress" aria-label={t("{n} signature(s) sur 2", { n: done })}>
          <span className={`sign-bar${clientSigned ? " is-done" : " is-next"}`} />
          <span className={`sign-bar${sellerSigned ? " is-done" : clientSigned ? " is-next" : ""}`} />
          <small>{t("{n} sur 2", { n: done })}</small>
        </div>
        <p className="sign-who">
          {!clientSigned
            ? t("Votre signature, puis celle de {from}.", { from })
            : !sellerSigned
              ? t("Signé par vous. {from} contresigne pour lancer la commande ; vous recevrez un e-mail à ce moment-là.", { from })
              : t("Signé par vous et par {from}. La commande est confirmée.", { from })}
        </p>
        {children && <div className="sign-action">{children}</div>}
      </div>
    </div>
  );
}
