import { useEffect, useState, type InputHTMLAttributes } from "react";
import { Input } from "~/components/ui/input";
import { screenIntl } from "../../i18n/core";

// Keep the edited text separate from the numeric model so clearing 0 stays empty.
// Sans `value` (formulaire libre, ex. prix d'une ligne personnalisée), le champ
// garde ce qui a été tapé : rien n'est effacé en quittant le champ.
export function NumberField({ value, onChange, onFocus, onBlur, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  const controlled = value !== undefined;
  const [text, setText] = useState(String(value ?? ""));
  const [focused, setFocused] = useState(false);
  useEffect(() => { if (controlled && !focused) setText(String(value ?? "")); }, [controlled, value, focused]);
  return <Input {...props} value={text}
    onFocus={event => { setFocused(true); event.currentTarget.select(); onFocus?.(event); }}
    onChange={event => {
      let next = event.currentTarget.value.replace(/^0+(?=\d)/, "");
      if (props.step === 1 && next !== "" && Number.isFinite(Number(next))) next = String(Math.round(Number(next)));
      event.currentTarget.value = next;
      setText(next);
      onChange?.(event);
    }}
    onBlur={event => { setFocused(false); if (controlled) setText(String(value ?? "")); onBlur?.(event); }}
  />;
}

/** « 1 234,50 € », « 1234.5 » ou « 320 » : le montant tapé, en euros ; null si illisible. */
export function parseAmount(text: string): number | null {
  const t = text.replace(/[\s  €]/g, "").replace(",", ".");
  if (t === "" || !/^\d*\.?\d*$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** Montant affiché dans un champ : deux décimales, séparateurs de la langue. */
export const formatAmount = (euros: number, locale = screenIntl(), grouping = true) =>
  new Intl.NumberFormat(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
    useGrouping: grouping,
  }).format(euros);

/**
 * Champ de prix (relecture du 14/12/2026, défaut 78) : « 320,00 » suivi de
 * « € » dans le champ, au lieu de « 320 » nu à côté de « 320,00 € ». Pendant
 * la saisie le texte tapé reste tel quel ; il se remet en forme en sortant.
 */
export function MoneyField({
  value,
  onValue,
  max = 1000000,
  className,
  onFocus,
  onBlur,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type" | "max"> & {
  /** Montant en euros. */
  value: number;
  onValue: (euros: number) => void;
  max?: number;
}) {
  const [text, setText] = useState<string | null>(null);
  return (
    <span className="money-field relative block">
      <Input
        {...props}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        className={["pr-7 text-right text-sm tabular-nums md:text-sm @max-[25rem]/devis:px-2", className].filter(Boolean).join(" ")}
        value={text ?? formatAmount(value)}
        onFocus={(event) => {
          setText(formatAmount(value, screenIntl(), false));
          const input = event.currentTarget;
          requestAnimationFrame(() => input.select());
          onFocus?.(event);
        }}
        onChange={(event) => {
          const next = event.currentTarget.value;
          setText(next);
          const n = parseAmount(next);
          if (n !== null && n <= max) onValue(Math.round(n * 100) / 100);
        }}
        onBlur={(event) => {
          setText(null);
          onBlur?.(event);
        }}
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted-foreground @max-[25rem]/devis:hidden"
      >
        €
      </span>
    </span>
  );
}
