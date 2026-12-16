import { Toggle } from "~/components/ui/toggle";
import { useState } from "react";
import { useT } from "../i18n/react";
import { Input } from "~/components/ui/input";

type Props = Omit<React.InputHTMLAttributes<HTMLInputElement>, "type">;

/**
 * Champ mot de passe avec un bouton pour voir ce qu'on tape. Dans un <label>
 * qui l'entoure, passer aria-label : sinon le nom lu du champ devient
 * « Mot de passe Afficher le mot de passe ».
 */
export function PasswordField(props: Props) {
  const [visible, setVisible] = useState(false);
  const { t } = useT();
  return (
    <span className="password-field">
      <Input {...props} type={visible ? "text" : "password"} />
      <Toggle
        size="sm"
        className="password-toggle"
        pressed={visible}
        aria-label={visible ? t("Masquer le mot de passe") : t("Afficher le mot de passe")}
        onPressedChange={setVisible}
      >
        {visible ? t("Masquer") : t("Afficher")}
      </Toggle>
    </span>
  );
}
