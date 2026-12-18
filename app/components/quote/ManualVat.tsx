import type { ReactNode } from "react";
import { FRANCHISE_NOTICE } from "../../domain/quote";
import { useT } from "../../i18n/react";

export function ManualVat({ rate, franchise, summary, children }: {
  rate: number;
  franchise: boolean;
  summary: ReactNode;
  children?: ReactNode;
}) {
  const { t } = useT();

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3">
      {summary}
      <span className="champ-aide">{franchise ? t(FRANCHISE_NOTICE) : t("TVA {rate} %", { rate })}</span>
      {children}
    </div>
  );
}
