import { useRef, useState } from "react";
import { useT } from "../../i18n/react";
import { useAutoDismiss } from "../useAutoDismiss";

export function CopyLink({ link, referral = false }: { link: string; referral?: boolean }) {
  const { t } = useT();
  const field = useRef<HTMLInputElement>(null);
  const [copied, setCopied] = useState<string | null>(null);
  useAutoDismiss(copied, () => setCopied(null), 2500);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(link);
    } catch {
      setCopied(null);
      field.current?.focus();
      field.current?.select();
    }
  };

  return (
    <div className={referral ? "ref-link" : "invite-link"}>
      <input
        ref={field}
        readOnly
        value={link}
        aria-label={referral ? t("Votre lien de parrainage") : t("Lien d'invitation")}
        onFocus={(event) => event.currentTarget.select()}
      />
      <button type="button" className={referral ? "primary" : undefined} onClick={copy} aria-live="polite">
        {copied === link ? t("Lien copié") : t("Copier le lien")}
      </button>
    </div>
  );
}
