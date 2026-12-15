import type { ReactNode } from "react";
import { useT } from "../i18n/react";

/**
 * Proposition signée : titre, référence, où en est la commande, puis la
 * prochaine étape. Audit du 15/12/2026 (constat 8) : plus de fausse vignette
 * ni d'avancement « 1 sur 2 », qui redisaient ce que la page montre.
 */
export function SignCard({
  title,
  subtitle,
  sellerSigned,
  children,
}: {
  title: string;
  subtitle: string;
  sellerSigned: boolean;
  children?: ReactNode;
}) {
  const { t } = useT();
  return (
    <div className="sign-card">
      <strong className="sign-title">{title}</strong>
      <span className="sign-sub">{subtitle}</span>
      <p className="sign-who">
        {sellerSigned
          ? t("Signé par vous et par votre architecte. La commande est confirmée.")
          : t("Signé par vous. Votre architecte contresigne ensuite ; vous recevrez un e-mail.")}
      </p>
      {children && <div className="sign-action">{children}</div>}
    </div>
  );
}
