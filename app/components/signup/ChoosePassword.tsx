import { Champ } from "../form/Champ";
import { PasswordField } from "../PasswordField";
import { useT } from "../../i18n/react";
import { Input } from "~/components/ui/input";

/**
 * « Choisir un mot de passe », le même pour l'invitation et le lien de mot de
 * passe oublié (audit du 15/12/2026). Un seul champ : « Afficher » remplace
 * la confirmation. Le champ caché donne l'adresse au gestionnaire de mots de
 * passe du navigateur.
 */
export function ChoosePassword({
  email,
  erreur,
  autoFocus = false,
}: {
  email: string;
  erreur?: string;
  autoFocus?: boolean;
}) {
  const { t } = useT();
  return (
    <>
      <Input
        type="email"
        name="username"
        autoComplete="username"
        value={email}
        readOnly
        style={{ display: "none" }}
      />
      <Champ label={t("Mot de passe")} erreur={erreur} aide={t("10 caractères au moins.")}>
        <PasswordField
          name="password"
          aria-label={t("Mot de passe")}
          autoComplete="new-password"
          minLength={10}
          maxLength={200}
          required
          autoFocus={autoFocus}
          data-requis={t("10 caractères au moins.")}
          data-format={t("Ajoutez des caractères : 10 au moins.")}
        />
      </Champ>
    </>
  );
}
