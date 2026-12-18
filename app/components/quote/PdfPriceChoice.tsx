import { isOneOf } from "../../domain/one-of";
import type { PdfPriceMode } from "../../domain/quote-prices";
import { useT } from "../../i18n/react";
import { RadioGroup, RadioGroupItem } from "~/components/ui/radio-group";

export function PdfOption<T extends string>({
  name, label, value, options, labels, onChange, disabled,
}: {
  name: string;
  label: string;
  value: string;
  options: readonly T[];
  labels: Record<T, string>;
  onChange: (choice: T) => void;
  disabled?: boolean;
}) {
  return (
    <div className="presentation-option">
      <span>{label}</span>
      <RadioGroup
        className="segmented inline-flex flex-wrap gap-1.5"
        aria-label={label}
        name={name}
        disabled={disabled}
        value={value}
        onValueChange={(next) => {
          if (isOneOf(options, next)) onChange(next);
        }}
      >
        {options.map((key) => (
          <label key={key} className={value === key ? "on" : ""}>
            <RadioGroupItem value={key} />
            {labels[key]}
          </label>
        ))}
      </RadioGroup>
    </div>
  );
}

export function PdfPriceChoice({ mode, onChange, disabled }: {
  mode: PdfPriceMode;
  onChange: (mode: PdfPriceMode) => void;
  disabled?: boolean;
}) {
  const { t } = useT();
  return (
    <PdfOption<PdfPriceMode>
      name="pdfPriceMode"
      label={t("Prix affichés")}
      value={mode}
      options={["tvac", "htva"]}
      labels={{ tvac: t("TVAC"), htva: t("HTVA") }}
      onChange={onChange}
      disabled={disabled}
    />
  );
}
