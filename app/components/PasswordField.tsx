import { useState } from "react";
import { useT } from "../i18n/react";
import { Input } from "~/components/ui/input";
import { Button } from "~/components/ui/button";

type Props = Omit<React.InputHTMLAttributes<HTMLInputElement>, "type">;

/** Champ mot de passe avec un bouton pour voir ce qu'on tape. */
export function PasswordField(props: Props) {
  const [visible, setVisible] = useState(false);
  const { t } = useT();
  return (
    <span className="password-field">
      <Input {...props} type={visible ? "text" : "password"} />
      <Button
        type="button"
        className="password-toggle"
        aria-pressed={visible}
        aria-label={visible ? t("Masquer le mot de passe") : t("Afficher le mot de passe")}
        onClick={() => setVisible((v) => !v)}
      >
        {visible ? t("Masquer") : t("Afficher")}
      </Button>
    </span>
  );
}
