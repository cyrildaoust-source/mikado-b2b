import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { PlaceAddress } from "../domain/address";
import { useT } from "../i18n/react";
import { jeton } from "../design/jetons";
import { Input } from "~/components/ui/input";

type Suggestion = { id: string; main: string; secondary: string };
const useClientLayout = typeof document === "undefined" ? useEffect : useLayoutEffect;

// Une réponse tardive ne doit pas déplacer l'écran. Dans une fiche, seul
// le formulaire peut défiler, et juste assez pour voir les suggestions.
export function useSuggestionList<T extends HTMLElement>(visible: boolean, items: readonly unknown[]) {
  const list = useRef<T>(null);
  useClientLayout(() => {
    const box = list.current;
    const field = document.activeElement;
    if (!visible || !box || !items.length || !field || field.getAttribute("aria-controls") !== box.id) return;
    const pane = box.closest<HTMLElement>(".modal-scroll");
    if (!pane && !matchMedia(`(max-width: ${jeton("--rupture-700")})`).matches) return;

    const frame = pane?.getBoundingClientRect();
    const viewport = window.visualViewport;
    const top = Math.max(frame?.top ?? 0, viewport?.offsetTop ?? 0);
    const bottom = Math.min(frame?.bottom ?? innerHeight, viewport ? viewport.offsetTop + viewport.height : innerHeight);
    const missing = box.getBoundingClientRect().bottom - bottom;
    const delta = Math.min(missing, field.getBoundingClientRect().top - top);
    if (delta > 0) (pane ?? window).scrollBy({ top: delta, behavior: "instant" });
  }, [visible, items]);
  return list;
}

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
  country = "",
  required,
  dataAttrs,
}: {
  endpoint?: string;
  country?: string;
  required?: boolean;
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
        const qs = new URLSearchParams({ q, session: session.current, pays: country, langue: lang });
        const res = await fetch(`${endpoint}?${qs}`, { signal: ctl.signal });
        const data = await res.json();
        if (data.enabled === false) enabled.current = false;
        const down = !res.ok || Boolean(data.error);
        setItems(down ? [] : (data.suggestions ?? []));
        setFailed(down && data.enabled !== false);
        setActive(-1);
        setOpen(data.enabled !== false && !down && input.current === document.activeElement);
      } catch {
        if (!ctl.signal.aborted) setFailed(true);
      } finally {
        if (abort.current === ctl) setBusy(false);
      }
    }, 250);
    return () => clearTimeout(timer.current);
    // Un autre pays relance la recherche sur ce qui est tapé.
  }, [value, country]);

  const pick = async (s: Suggestion) => {
    setOpen(false);
    setItems([]);
    typed.current = false;
    onChange(s.main);
    try {
      const qs = new URLSearchParams({ id: s.id, session: session.current, langue: lang });
      const res = await fetch(`${endpoint}?${qs}`);
      const data = await res.json();
      if (data.address) onPick(data.address);
      else setFailed(true);
    } catch {
      setFailed(true);
    }
    session.current = newSession();
  };

  const showList = open && !failed && (items.length > 0 || (!busy && value.trim().length >= 3));
  const list = useSuggestionList<HTMLUListElement>(showList, items);
  useClientLayout(() => {
    if (active < 0 || document.activeElement !== input.current) return;
    list.current?.children[active]?.scrollIntoView({ block: "nearest", behavior: "instant" });
  }, [active, list]);
  return (
    <div className="address-search">
      <Input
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
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-busy={busy || undefined}
        aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
        onChange={(e) => {
          typed.current = true;
          setFailed(false);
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
        <ul ref={list} className="address-suggestions" id={listId} role="listbox">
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
