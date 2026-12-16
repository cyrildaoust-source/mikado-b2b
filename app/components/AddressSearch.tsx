import { useEffect, useId, useRef, useState } from "react";
import type { PlaceAddress } from "../domain/address";
import type { ControleProps } from "./form/Champ";
import { useT } from "../i18n/react";
import { jeton } from "../design/jetons";

type Suggestion = { id: string; main: string; secondary: string };

const newSession = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : String(Math.random()).slice(2);

export function AddressSearch({
  value,
  onChange,
  onPick,
  name,
  id,
  autoFocus,
  autoComplete = "address-line1",
  placeholder,
  endpoint = "/app/adresses",
  country,
  required,
  dataAttrs,
  ...aria
}: ControleProps & {
  endpoint?: string;
  country: string;
  required?: boolean;
  dataAttrs?: Record<string, string>;
  value: string;
  onChange: (v: string) => void;
  onPick: (a: PlaceAddress) => void;
  name?: string;
  autoFocus?: boolean;
  autoComplete?: string;
  placeholder?: string;
}) {
  const { t, lang } = useT();
  const listId = useId();
  const [items, setItems] = useState<Suggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [busy, setBusy] = useState(false);
  // Constat 35 : un seul message quand la recherche échoue, dans la langue
  // de l'écran ; la liste ne dit pas en même temps « aucune adresse ».
  const [failed, setFailed] = useState(false);
  const enabled = useRef(true);
  const session = useRef(newSession());
  const typed = useRef(false);
  const detail = useRef<AbortController>();
  const latestPick = useRef(onPick);
  latestPick.current = onPick;
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => () => detail.current?.abort(), [country, endpoint]);

  useEffect(() => {
    setOpen(false);
    setItems([]);
    setActive(-1);
    setFailed(false);
    setBusy(false);
    const q = value.trim();

    if (!typed.current || !enabled.current || q.length < 3) return;
    const ctl = new AbortController();

    const timer = setTimeout(async () => {
      setBusy(true);
      try {
        const qs = new URLSearchParams({ q, session: session.current, pays: country, langue: lang });
        const res = await fetch(`${endpoint}?${qs}`, { signal: ctl.signal });
        const data = await res.json();

        if (ctl.signal.aborted) return;
        if (data.enabled === false) enabled.current = false;
        const down = !res.ok || Boolean(data.error);
        setItems(down ? [] : (data.suggestions ?? []));
        setFailed(down && data.enabled !== false);

        if (document.activeElement !== input.current) return;
        setOpen(data.enabled !== false && !down);
        // Téléphone : le champ remonte pour laisser voir les suggestions
        // au-dessus du clavier.
        if (data.enabled !== false && window.matchMedia(`(max-width: ${jeton("--rupture-700")})`).matches)
          input.current?.scrollIntoView({ block: "start", behavior: "smooth" });
      } catch {
        if (!ctl.signal.aborted) setFailed(true);
      } finally {
        if (!ctl.signal.aborted) setBusy(false);
      }
    }, 250);

    return () => {
      clearTimeout(timer);
      ctl.abort();
    };
  }, [value, country, endpoint, lang]);

  const pick = async (s: Suggestion) => {
    setOpen(false);
    setItems([]);
    typed.current = false;
    onChange(s.main);
    const ctl = new AbortController();
    detail.current = ctl;
    const qs = new URLSearchParams({ id: s.id, session: session.current, langue: lang });
    session.current = newSession();
    try {
      const res = await fetch(`${endpoint}?${qs}`, { signal: ctl.signal });
      const data = await res.json();

      if (ctl.signal.aborted) return;
      const address = data.address;

      if (res.ok && address?.address1 && (!address.countryCode || address.countryCode === country))
        latestPick.current(address);
      else setFailed(true);
    } catch {
      if (!ctl.signal.aborted) setFailed(true);
    }
  };

  const showList = open && !failed && (items.length > 0 || (!busy && value.trim().length >= 3));
  return (
    <div className="address-search">
      <input
        ref={input}
        id={id}
        name={name}
        value={value}
        autoFocus={autoFocus}
        autoComplete={autoComplete}
        placeholder={placeholder ?? t("Commencez à taper l’adresse")}
        maxLength={150}
        required={required}
        {...dataAttrs}
        {...aria}
        role="combobox"
        aria-expanded={showList}
        aria-controls={showList ? listId : undefined}
        aria-autocomplete="list"
        aria-busy={busy || undefined}
        aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
        onChange={(e) => {
          detail.current?.abort();
          typed.current = true;
          setFailed(false);
          onChange(e.target.value);
        }}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onFocus={() => items.length && setOpen(true)}
        onKeyDown={(e) => {
          if (!showList) return;

          if (e.key === "Escape") {
            e.preventDefault();
            setOpen(false);

            return;
          }

          if (!items.length) return;
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            const step = e.key === "ArrowDown" ? 1 : -1;
            setActive((i) => i < 0 && step < 0 ? items.length - 1 : (i + step + items.length) % items.length);
          } else if (e.key === "Enter" && active >= 0) {
            e.preventDefault();
            pick(items[active]);
          }
        }}
      />
      {showList && (
        <ul className="address-suggestions" id={listId} role="listbox">
          {items.map((s, i) => (
            <li
              key={s.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(s)}
            >
              <strong>{s.main}</strong>
              {s.secondary && <span>{s.secondary}</span>}
            </li>
          ))}
          {!items.length && (
            <li className="address-empty" aria-disabled="true">
              {t("Aucune adresse trouvée. Saisissez-la.")}
            </li>
          )}
          <li className="address-credit" aria-hidden="true">
            {t("Suggestions Google")}
          </li>
        </ul>
      )}
      {failed && (
        <p className="field-hint error" role="status">
          {t("Recherche indisponible, saisissez l’adresse à la main.")}
        </p>
      )}
    </div>
  );
}
