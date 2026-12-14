
import { useT } from "../i18n/react";
export function Optional({ children }: { children: string }) {
  const { t } = useT();
  return (
    <span className="field-label">
      {children} <span className="field-optional">{t("facultatif")}</span>
    </span>
  );
}
