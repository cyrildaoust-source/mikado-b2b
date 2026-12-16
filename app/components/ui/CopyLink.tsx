import { useEffect, useRef } from "react";
import { useClipboard } from "@mantine/hooks";
import { useT } from "../../i18n/react";
import { Button } from "./button";
import { Input } from "./input";

export function CopyLink({ link, referral = false }: { link: string; referral?: boolean }) {
  const { t } = useT();
  const field = useRef<HTMLInputElement>(null);
  const { copied, copy, error, reset } = useClipboard({ timeout: 2500 });
  useEffect(() => {
    if (!error) return;
    field.current?.focus();
    field.current?.select();
    reset();
  }, [error]);
  useEffect(() => reset(), [link]);

  return (
    <div className={referral ? "ref-link" : "invite-link"}>
      <Input
        ref={field}
        readOnly
        value={link}
        aria-label={referral ? t("Votre lien de parrainage") : t("Lien d'invitation")}
        onFocus={(event) => event.currentTarget.select()}
      />
      <Button type="button" variant={referral ? "default" : "secondary"} onClick={() => copy(link)} aria-live="polite">
        {copied ? t("Lien copié") : t("Copier le lien")}
      </Button>
    </div>
  );
}
