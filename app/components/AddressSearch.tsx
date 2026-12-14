import { useEffect, useId, useRef, useState } from "react";
import type { PlaceAddress } from "../domain/address";
import { useT } from "../i18n/react";

type Suggestion = { id: string; main: string; secondary: string };

const newSession = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : String(Math.random()).slice(2);

/**
 * Champ d'adresse avec suggestions Google (Cyril, 04/12/2026) : on tape le
 * début de l'adresse, on choisit la bonne, et rue, code postal, ville et pays
 * se remplissent. La saisie libre reste possible ; sans clé Google, c'est un
 * champ simple.
 */
export function AddressSearch({
  value,
  onChange,
  onPick,
  name,
  id,
  autoFocus,
  autoComplete = "address-line1",
  placeholder = "Commencez à taper l’adresse",
  endpoint = "/app/adresses",
  country = "",
  required,
  dataAttrs,
}: {
  /** Adresse du service de suggestions : l'outil, ou la page client (/d/…/adresses). */
  endpoint?: string;
  /** Pays choisi (code ISO) : les suggestions se limitent à ce pays. */
  country?: string;
  required?: boolean;
  /** Messages du contrôle de formulaire (data-requis…). */
  dataAttrs?: Record<string, string>;
  value: string;
  onChange: (v: string) => void;
  onPick: (a: PlaceAddress) => void;
  name?: string;
  id?: string;
  autoFocus?: boolean;
  autoComplete?: string;
  placeholder?: string;
}) {
  const { t } = useT();
  const listId = useId();
  const [items, setItems] = useState<Suggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const enabled = useRef(true);
  const session = useRef(newSession());
  const typed = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const abort = useRef<AbortController>(undefined);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!typed.current || !enabled.current) return;
    clearTimeout(timer.current);
    const q = value.trim();
    if (q.length < 3) {
      abort.current?.abort();
      setItems([]);
      setOpen(false);
      return;
    }
    timer.current = setTimeout(async () => {
      abort.current?.abort();
      const ctl = new AbortController();
      abort.current = ctl;
      setBusy(true);
      try {
        const qs = new URLSearchParams({ q, s: session.current, pays: country });
        const res = await fetch(`${endpoint}?${qs}`, { signal: ctl.signal });
        const data = await res.json();
        if (data.enabled === false) enabled.current = false;
        setItems(data.suggestions ?? []);
        setError(data.error ?? "");
        setActive(-1);
        setOpen(data.enabled !== false);
        // Téléphone : le champ remonte pour laisser voir les suggestions
        // au-dessus du clavier.
        if (data.enabled !== false && window.matchMedia("(max-width: 700px)").matches)
          input.current?.scrollIntoView({ block: "start", behavior: "smooth" });
      } catch (e) {
        // SAFETY: fetch ne rejette qu'avec une Error (AbortError ou TypeError réseau).
        if ((e as Error).name !== "AbortError") setError("Recherche d’adresse indisponible.");
      } finally {
        if (abort.current === ctl) setBusy(false);
      }
    }, 250);
    return () => clearTimeout(timer.current);
  }, [value]);

  const pick = async (s: Suggestion) => {
    setOpen(false);
    setItems([]);
    typed.current = false;
    onChange(s.main);
    try {
      const qs = new URLSearchParams({ id: s.id, s: session.current });
      const res = await fetch(`${endpoint}?${qs}`);
      const data = await res.json();
      if (data.address) onPick(data.address);
      else setError(data.error ?? "Adresse introuvable, complétez-la à la main.");
    } catch {
      setError("Adresse introuvable, complétez-la à la main.");
    }
    session.current = newSession();
  };

  const showList = open && (items.length > 0 || (!busy && value.trim().length >= 3));
  return (
    <div className="address-search">
      <input
        ref={input}
        id={id}
        name={name}
        value={value}
        autoFocus={autoFocus}
        autoComplete={autoComplete}
        placeholder={placeholder}
        maxLength={150}
        required={required}
        {...dataAttrs}
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-busy={busy || undefined}
        aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
        onChange={(e) => {
          typed.current = true;
          setError("");
          onChange(e.target.value);
        }}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onFocus={() => items.length && setOpen(true)}
        onKeyDown={(e) => {
          if (!showList || !items.length) return;
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            const step = e.key === "ArrowDown" ? 1 : -1;
            setActive((i) => (i + step + items.length) % items.length);
          } else if (e.key === "Enter" && active >= 0) {
            e.preventDefault();
            pick(items[active]);
          } else if (e.key === "Escape") {
            setOpen(false);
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
              {t("Aucune adresse trouvée. Vous pouvez la saisir à la main.")}
            </li>
          )}
          <li className="address-credit" aria-hidden="true">
            {t("Suggestions Google")}
          </li>
        </ul>
      )}
      {error && <p className="field-hint error">{error}</p>}
    </div>
  );
}
