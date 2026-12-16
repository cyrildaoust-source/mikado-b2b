import { Toggle } from "~/components/ui/toggle";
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
      className={`lang-switch border-0${full ? " lang-switch-full" : ""} ${className}`.trim()}
      aria-label={t("Langue")}
    >
      <input type="hidden" name="next" value={pathname + search} />
      {LANGS.map((l) => (
        <Toggle
          key={l}
          type="submit"
          size="sm"
          name="lang"
          value={l}
          lang={l}
          pressed={l === lang}
          aria-label={full ? undefined : `${LANG_SHORT[l]}, ${LANG_NAMES[l]}`}
        >
          {full ? LANG_NAMES[l] : LANG_SHORT[l]}
        </Toggle>
      ))}
    </Form>
  );
}
