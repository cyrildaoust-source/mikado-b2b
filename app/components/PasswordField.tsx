import { useState } from "react";
import { useT } from "../i18n/react";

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
      <input {...props} type={visible ? "text" : "password"} />
      <button
        type="button"
        className="password-toggle"
        aria-pressed={visible}
        aria-label={visible ? t("Masquer le mot de passe") : t("Afficher le mot de passe")}
        onClick={() => setVisible((v) => !v)}
      >
        {visible ? t("Masquer") : t("Afficher")}
      </button>
    </span>
  );
}
