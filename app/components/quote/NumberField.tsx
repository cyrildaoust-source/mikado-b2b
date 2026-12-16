import { useEffect, useId, useRef, useState, type InputHTMLAttributes } from "react";
import { useT } from "../../i18n/react";
import { Input } from "~/components/ui/input";

export function NumberField({ value, onChange, onFocus, onBlur, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  const controlled = value !== undefined;
  const [text, setText] = useState(String(value ?? ""));
  const [focused, setFocused] = useState(false);
  useEffect(() => { if (controlled && !focused) setText(String(value ?? "")); }, [controlled, value, focused]);
  return <Input {...props} value={text}
    onFocus={event => { setFocused(true); event.currentTarget.select(); onFocus?.(event); }}
    onChange={event => {
      const next = event.currentTarget.value.replace(/^0+(?=\d)/, "");
      event.currentTarget.value = next;
      setText(next);
      onChange?.(event);
    }}
    onBlur={event => { setFocused(false); if (controlled) setText(String(value ?? "")); onBlur?.(event); }}
  />;
}

type DecimalProps = {
  "aria-label"?: string;
  name?: string;
  price?: boolean;
  value?: number;
  onValue?: (next: number) => void;
};

// Le séparateur admis par type="number" dépend du système, même en fr-BE.
// Lire le texte entier évite de transformer « 19,95 » en « 1995 ».
export function DecimalField({ value, price, onValue, ...props }: DecimalProps) {
  const { t, lang } = useT();
  const id = useId();
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState("");
  const initial = useRef(value);
  const shown = String(value ?? "").replace(".", lang === "en" ? "." : ",");
  return (
    <>
      <Input
        {...props}
        type="text"
        inputMode="decimal"
        style={{ textAlign: "right" }}
        required
        value={text ?? shown}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? id : undefined}
        onFocus={(event) => {
          initial.current = value;
          event.currentTarget.select();
        }}
        onChange={(event) => {
          const field = event.currentTarget;
          const raw = field.value.trim();
          const next = Number(raw.replace(",", "."));
          const message = !raw
            ? "Saisissez une valeur."
            : !/^(?:\d+|\d*[.,]\d{1,2})$/.test(raw)
              ? "Saisie non appliquée. Deux décimales maximum."
              : price && next > 1000000
                ? "Prix maximal : 1 000 000 €."
                : !price && next > 100
                  ? "Saisissez un pourcentage entre 0 et 100."
                  : "";
          field.setCustomValidity(message ? t(message) : "");
          setText(field.value);
          // Pendant la frappe, une virgule finale n'est pas encore une erreur.
          setError(/^\d*[.,]$/.test(raw) ? "" : message);
          // Un préfixe valide d'une saisie invalide ne doit pas être enregistré.
          const amount = message ? initial.current : next;
          if (amount !== undefined && amount !== value) onValue?.(amount);
        }}
        onBlur={(event) => {
          if (!event.currentTarget.validity.valid)
            setError(error || (event.currentTarget.value ? "Saisie non appliquée. Deux décimales maximum." : "Saisissez une valeur."));
          else if (value !== undefined) setText(null);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape" && onValue && text !== null) {
            event.preventDefault();
            event.stopPropagation();
            event.currentTarget.setCustomValidity("");
            setError("");
            setText(null);
            if (initial.current !== undefined) onValue(initial.current);
          }
        }}
      />
      {error && <small className="danger-text" id={id} role="alert">{t(error)}</small>}
    </>
  );
}
