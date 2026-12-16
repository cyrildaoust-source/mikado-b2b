import { useRef, useState } from "react";
import { useT } from "../../i18n/react";
import { useAutoDismiss } from "../useAutoDismiss";
import { Button } from "./button";
import { Input } from "./input";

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
      <Input
        ref={field}
        readOnly
        value={link}
        aria-label={referral ? t("Votre lien de parrainage") : t("Lien d'invitation")}
        onFocus={(event) => event.currentTarget.select()}
      />
      <Button type="button" variant={referral ? "default" : "secondary"} onClick={copy} aria-live="polite">
        {copied === link ? t("Lien copié") : t("Copier le lien")}
      </Button>
    </div>
  );
}
