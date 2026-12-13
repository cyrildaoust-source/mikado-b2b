import { Form, useLocation } from "react-router";
import { LANGS, LANG_NAMES, LANG_SHORT } from "../i18n/core";
import { useT } from "../i18n/react";

/**
 * Choix de la langue de l'interface (13/12/2026) : trois boutons FR, NL, EN.
 * La langue est gardée dans le compte et sur cet appareil ; la page se
 * recharge dans la langue choisie, au même endroit.
 */
export function LangSwitch({ className = "" }: { className?: string }) {
  const { lang, t } = useT();
  const { pathname, search } = useLocation();
  return (
    <Form
      method="post"
      action="/langue"
      reloadDocument
      className={`lang-switch ${className}`.trim()}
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
          aria-label={LANG_NAMES[l]}
        >
          {LANG_SHORT[l]}
        </button>
      ))}
    </Form>
  );
}
