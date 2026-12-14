import { Form, useLocation } from "react-router";
import { LANGS, LANG_NAMES, LANG_SHORT } from "../i18n/core";
import { useT } from "../i18n/react";

/**
 * Choix de la langue de l'interface (13/12/2026) : trois boutons FR, NL, EN.
 * La langue est gardée dans le compte et sur cet appareil ; la page se
 * recharge dans la langue choisie, au même endroit.
 */
export function LangSwitch({
  className = "",
  full = false,
}: {
  className?: string;
  /** Noms complets (« Nederlands ») au lieu de FR, NL, EN : réglage de Mon compte. */
  full?: boolean;
}) {
  const { lang, t } = useT();
  const { pathname, search } = useLocation();
  return (
    <Form
      method="post"
      action="/langue"
      reloadDocument
      className={`lang-switch${full ? " lang-switch-full" : ""} ${className}`.trim()}
      aria-label={t("Langue")}
    >
      <input type="hidden" name="next" value={pathname + search} />
      {LANGS.map((l) => (
        <button
          key={l}
          name="lang"
          value={l}
          lang={l}
          aria-pressed={l === lang}
          title={LANG_NAMES[l]}
          // Le nom accessible commence par le texte affiché (« FR »), sinon
          // la commande vocale « cliquer FR » ne trouve pas le bouton (axe,
          // label-content-name-mismatch, audit du 14/12/2026).
          aria-label={full ? undefined : `${LANG_SHORT[l]} (${LANG_NAMES[l]})`}
        >
          {full ? LANG_NAMES[l] : LANG_SHORT[l]}
        </button>
      ))}
    </Form>
  );
}
