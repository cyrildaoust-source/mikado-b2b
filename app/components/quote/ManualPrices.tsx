import { useState } from "react";
import { DISPLAY_VAT } from "../../domain/pro";
import type { Line } from "../../domain/quote";
import {
  manualPrice,
  manualPriceMax,
  manualUnitGross,
  type ManualPriceField,
} from "../../domain/manual-pricing";
import { useT } from "../../i18n/react";
import { LIBELLES } from "../../i18n/libelles";
import { MoneyInput } from "../MoneyInput";

export function cents(value: string) {
  return /\d/.test(value) ? Math.round(Number(value.replace(",", ".")) * 100) : undefined;
}

// Seul le champ réellement modifié fait foi, y compris si le focus change.
export function useManualPrices(line?: Line) {
  const { lang } = useT();
  const rate = line ? (line.taxable ? line.vatRate ?? DISPLAY_VAT : 0) : DISPLAY_VAT;
  const format = (amount?: number) => amount === undefined ? "" :
    (amount / 100).toFixed(2).replace(".", lang === "en" ? "." : ",");
  const [draft, setDraft] = useState<{ field: ManualPriceField; text: string } | null>(null);
  const field = draft?.field ?? (line?.manualGross !== undefined ? "gross" : "net");
  const amount = draft ? cents(draft.text) : line && (field === "gross" ? manualUnitGross(line) : line.price);
  const calculation = amount !== undefined && amount <= manualPriceMax(field, rate)
    ? manualPrice(field, amount, rate)
    : undefined;
  const value = (key: ManualPriceField) =>
    draft?.field === key ? draft.text : format(calculation?.[key]);

  return { rate, format, field, calculation, value, draft, setDraft };
}

export function ManualUnitPrices({ line, onChange, product = false }: {
  product?: boolean;
  line: Line;
  onChange: (patch: Partial<Line>) => void;
}) {
  const { t, money } = useT();
  const { rate, calculation, value, draft, setDraft } = useManualPrices(line);

  function input(field: ManualPriceField) {
    const invalid = draft?.field === field && !calculation;

    return (
      <label>
        {product ? <span className="field-label">{t(LIBELLES.prix)}</span>
          : field === "net" ? t("Prix hors TVA") : t("Prix TVAc")}
        <MoneyInput
          aria-label={product ? t("Prix {name}", { name: line.name }) : undefined}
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
          {cents(draft.text) === undefined ? t("Saisissez une valeur.")
            : t("Le maximum est de {max}.", { max: money(manualPriceMax(field, rate)) })}
        </small>}
      </label>
    );
  }

  if (product) return input("net");
  return <div className="service-unit-prices">{input("net")}{input("gross")}</div>;
}
