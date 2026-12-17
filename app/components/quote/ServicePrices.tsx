import { useState } from "react";
import { DISPLAY_VAT } from "../../domain/pro";
import type { Line } from "../../domain/quote";
import {
  servicePrice,
  servicePriceMax,
  serviceUnitGross,
  type ServicePriceField,
} from "../../domain/service-pricing";
import { useT } from "../../i18n/react";
import { ServiceMoneyInput } from "../ServiceMoneyInput";

export function cents(value: string) {
  return /\d/.test(value) ? Math.round(Number(value.replace(",", ".")) * 100) : undefined;
}

// Seul le champ réellement modifié fait foi, y compris si le focus change.
export function useServicePrices(line?: Line) {
  const { lang } = useT();
  const rate = line ? (line.taxable ? line.vatRate ?? DISPLAY_VAT : 0) : DISPLAY_VAT;
  const format = (amount?: number) => amount === undefined ? "" :
    (amount / 100).toFixed(2).replace(".", lang === "en" ? "." : ",");
  const [draft, setDraft] = useState<{ field: ServicePriceField; text: string } | null>(null);
  const field = draft?.field ?? (line?.serviceGross !== undefined ? "gross" : "net");
  const amount = draft ? cents(draft.text) : line && (field === "gross" ? serviceUnitGross(line) : line.price);
  const calculation = amount !== undefined && amount <= servicePriceMax(field, rate)
    ? servicePrice(field, amount, rate)
    : undefined;
  const value = (key: ServicePriceField) =>
    draft?.field === key ? draft.text : format(calculation?.[key]);

  return { rate, format, field, calculation, value, draft, setDraft };
}

export function ServiceUnitPrices({ line, onChange }: {
  line: Line;
  onChange: (patch: Partial<Line>) => void;
}) {
  const { t, money } = useT();
  const { rate, calculation, value, draft, setDraft } = useServicePrices(line);

  function input(field: ServicePriceField) {
    const invalid = draft?.field === field && !calculation && cents(draft.text) !== undefined;

    return (
      <label>
        {field === "net" ? t("Prix hors TVA") : t("Prix TVAc")}
        <ServiceMoneyInput
          className="text-right tabular-nums"
          value={value(field)}
          aria-invalid={invalid}
          onValueChange={(text) => setDraft({ field, text })}
          onKeyDown={(event) => {
            if (event.key === "Escape" && draft) {
              event.preventDefault();
              event.stopPropagation();
              setDraft(null);
            } else if (event.key === "Enter") {
              event.preventDefault();
              event.currentTarget.blur();
            }
          }}
          onBlur={() => {
            if (draft && calculation) onChange(calculation.patch);
            setDraft(null);
          }}
        />
        {invalid && <small className="danger-text" role="alert">
          {t("Le maximum est de {max}.", { max: money(servicePriceMax(field, rate)) })}
        </small>}
      </label>
    );
  }

  return <div className="service-unit-prices">{input("net")}{input("gross")}</div>;
}
