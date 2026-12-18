import { useEffect, useRef, useState } from "react";
import type { Customer } from "./ProductPicker";
import { useSuggestionList } from "../AddressSearch";
import { Champ } from "../form/Champ";
import { EMAIL_MESSAGE, EMAIL_PATTERN } from "../../domain/form-messages";
import { useT } from "../../i18n/react";
import { Input } from "~/components/ui/input";

export function CustomerEmailAutocomplete({
  value,
  disabled,
  onChange,
  onSelect,
  error: fieldError,
  hint,
}: {
  error?: string;
  hint?: string;
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
  onSelect: (customer: Customer) => void;
}) {
  const { t } = useT();
  const [items, setItems] = useState<Customer[]>([]);
  const [focused, setFocused] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const seq = useRef(0);
  const query = value.trim();

  useEffect(() => {
    if (!focused || query.length < 2) {
      setItems([]);
      setBusy(false);
      setError(false);
      return;
    }
    const current = ++seq.current;
    const timer = window.setTimeout(async () => {
      setBusy(true);
      setError(false);
      try {
        const url = new URL("/app/catalog", location.origin);
        url.searchParams.set("kind", "customers");
        url.searchParams.set("q", query);
        const response = await fetch(url);
        if (!response.ok) throw Error();
        // SAFETY: la route des clients renvoie toujours { items }.
        const data = (await response.json()) as { items: Customer[] };
        if (seq.current === current)
          setItems(data.items.filter((customer) => customer.email).slice(0, 6));
      } catch {
        if (seq.current === current) setError(true);
      } finally {
        if (seq.current === current) setBusy(false);
      }
    }, 250);
    return () => {
      window.clearTimeout(timer);
      seq.current++;
    };
  }, [focused, query]);

  const show = focused && query.length >= 2;
  const expanded = show && !busy && !error && items.length > 0;
  const list = useSuggestionList<HTMLDivElement>(expanded, items);
  return (
    <div className="email-autocomplete">
      <Champ label={t("E-mail")} facultatif erreur={fieldError} aide={hint}>
        <Input
          type="email"
          name="email"
          pattern={EMAIL_PATTERN}
          autoCapitalize="none"
          spellCheck={false}
          data-format={EMAIL_MESSAGE}
          autoComplete="email"
          inputMode="email"
          maxLength={254}
          disabled={disabled}
          value={value}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={expanded}
          aria-controls={expanded ? "customer-email-suggestions" : undefined}
          onFocus={() => setFocused(true)}
          onBlur={() => window.setTimeout(() => setFocused(false), 120)}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") setFocused(false);
          }}
        />
      </Champ>
      {show && busy && (
        <p className="email-suggestions" role="status">
          {t("Recherche dans Shopify…")}
        </p>
      )}
      {show && !busy && error && (
        <p className="email-suggestions" role="alert">
          {t("Suggestions Shopify indisponibles.")}
        </p>
      )}
      {expanded && (
        <div
          ref={list}
          id="customer-email-suggestions"
          className="email-suggestions"
          role="listbox"
          aria-label={t("Clients Shopify suggérés")}
        >
          {items.map((customer) => (
              <button
                type="button"
                role="option"
                aria-selected={false}
                key={customer.id || customer.email}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  onSelect(customer);
                  setFocused(false);
                }}
              >
                <span>
                  <strong>{customer.email}</strong>
                  <small>
                    {customer.address.company || customer.name}
                    {customer.address.city ? ` · ${customer.address.city}` : ""}
                  </small>
                </span>
              </button>
            ))}
        </div>
      )}
    </div>
  );
}
