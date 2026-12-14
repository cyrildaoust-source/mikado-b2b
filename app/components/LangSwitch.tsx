import { Form, useLocation } from "react-router";
import { LANGS, LANG_NAMES, LANG_SHORT } from "../i18n/core";
import { useT } from "../i18n/react";

export function LangSwitch({
  className = "",
  full = false,
}: {
  className?: string;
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
          aria-label={LANG_NAMES[l]}
        >
          {full ? LANG_NAMES[l] : LANG_SHORT[l]}
        </button>
      ))}
    </Form>
  );
}
