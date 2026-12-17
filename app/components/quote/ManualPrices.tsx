import { useState } from "react";
import { DISPLAY_VAT } from "../../domain/pro";
import type { Line } from "../../domain/quote";
import {
  areaPrice,
  manualPrice,
  manualPriceMax,
  manualUnitGross,
  surfaceLabel,
  type ManualPriceField,
} from "../../domain/manual-pricing";
import { useT } from "../../i18n/react";
import { LIBELLES } from "../../i18n/libelles";
import { MoneyInput } from "../MoneyInput";
import { Button } from "../ui/button";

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
  const amount = draft ? cents(draft.text) : line &&
    (line.areaPricing?.unitCents ?? (field === "gross" ? manualUnitGross(line) : line.price));
  const calculation = amount !== undefined && amount <= manualPriceMax(field, rate)
    ? manualPrice(field, amount, rate)
    : undefined;
  const value = (key: ManualPriceField) =>
    draft?.field === key ? draft.text : format(calculation?.[key]);

  return { rate, format, field, calculation, value, draft, setDraft };
}

export function LineSurface({ area, name, onEdit, product }: {
  area: NonNullable<Line["areaPricing"]>;
  name: string;
  onEdit?: () => void;
  product?: boolean;
}) {
  const { t, lang } = useT();
  const label = surfaceLabel(area.hundredths, lang);
  return (
    <div className={product ? "line-fixed-price min-w-0" : "grid min-w-0 gap-1 text-sm"}>
      <span className="field-label">{t("Surface (m²)")}</span>
      <Button type="button" variant="link" className="h-auto min-w-0 px-0 tabular-nums whitespace-normal wrap-anywhere"
        aria-label={t("Modifier la surface de {name}", { name })} disabled={!onEdit} onClick={onEdit}>
        {label}
      </Button>
    </div>
  );
}

export function ManualUnitPrices({ line, onChange, product = false }: {
  product?: boolean;
  line: Line;
  onChange: (patch: Partial<Line>) => void;
}) {
  const { t, money } = useT();
  const { rate, calculation, field: source, value, draft, setDraft } = useManualPrices(line);
  const area = line.areaPricing;
  const total = area && calculation
    ? areaPrice(source, calculation[source], area.hundredths, rate)
    : calculation;

  function input(field: ManualPriceField) {
    const invalid = draft?.field === field && !total;
    const label = area
      ? (field === "net" ? t("Prix HTVA/m²") : t("Prix TVAc/m²"))
      : (field === "net" ? t("Prix hors TVA") : t("Prix TVAc"));

    return (
      <label>
        {product ? <span className="field-label">{area ? `${t("HTVA")}/m²` : t(LIBELLES.prix)}</span> : label}
        <MoneyInput
          aria-label={product
            ? area ? t("Prix au m² de {name}", { name: line.name }) : t("Prix {name}", { name: line.name })
            : undefined}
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
            if (draft && total) onChange(total.patch);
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
