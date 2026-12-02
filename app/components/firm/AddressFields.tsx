import { useEffect, useId, useRef, useState } from "react";
import { COUNTRIES, type Address } from "../../domain/address";

type Suggestion = { id: string; main: string; secondary: string };

const newSession = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : String(Math.random()).slice(2);

/**
 * Adresse du cabinet : recherche Google (si la clé est posée), puis rue, boîte,
 * code postal, commune et pays, toujours modifiables. Un code postal belge
 * propose sa commune, avec ou sans Google.
 */
export function AddressFields({
  value,
  onChange,
  initialPlaceId,
  search,
}: {
  value: Address;
  onChange: (a: Address) => void;
  initialPlaceId: string;
  search: boolean;
}) {
  const [placeId, setPlaceId] = useState(initialPlaceId);
  const [cities, setCities] = useState<string[]>([]);
  // Code postal dont la liste des communes est arrivée.
  const [checked, setChecked] = useState("");
  const set = (patch: Partial<Address>, keepPlace = false) => {
    if (!keepPlace) setPlaceId("");
    onChange({ ...value, ...patch });
  };

  // Communes du code postal belge.
  const typed = useRef(false);
  useEffect(() => {
    const code = value.postalCode.trim();
    if (value.country !== "BE" || !/^\d{4}$/.test(code)) {
      setCities([]);
      return;
    }
    const ctl = new AbortController();
    fetch(`/app/cabinet/adresse?cp=${code}`, { signal: ctl.signal })
      .then((r) => r.json())
      .then((d: { cities: string[] }) => {
        setCities(d.cities);
        setChecked(code);
        // Code postal changé à la main : la commune suit (une seule, elle se
        // remplit ; plusieurs, on choisit). Une commune venue de Google ou de
        // l'ancienne fiche n'est pas touchée.
        if (typed.current && !d.cities.includes(value.city))
          onChange({ ...value, city: d.cities.length === 1 ? d.cities[0] : "" });
        typed.current = false;
      })
      .catch(() => {});
    return () => ctl.abort();
  }, [value.postalCode, value.country]);

  const verified = Boolean(placeId);
  const unknownCode =
    value.country === "BE" &&
    /^\d{4}$/.test(value.postalCode) &&
    checked === value.postalCode &&
    cities.length === 0;

  return (
    <div className="firm-address">
      {search && (
        <AddressSearch
          onPick={(a, id) => {
            setPlaceId(id);
            onChange(a);
          }}
        />
      )}
      <input type="hidden" name="placeId" value={placeId} />
      <div className="firm-fields firm-address-grid">
        <label className="firm-street">
          Rue et numéro
          <input
            name="street"
            value={value.street}
            onChange={(e) => set({ street: e.target.value })}
            maxLength={200}
            autoComplete="address-line1"
            placeholder="Avenue Brugmann 12"
          />
        </label>
        <label className="firm-box">
          Boîte
          <input
            name="box"
            value={value.box}
            onChange={(e) => set({ box: e.target.value }, true)}
            maxLength={20}
            autoComplete="address-line2"
          />
        </label>
        <label className="firm-postal">
          Code postal
          <input
            name="postalCode"
            value={value.postalCode}
            onChange={(e) => {
              typed.current = true;
              set({ postalCode: e.target.value });
            }}
            maxLength={12}
            inputMode={value.country === "BE" ? "numeric" : "text"}
            autoComplete="postal-code"
            placeholder="1180"
            aria-invalid={unknownCode || undefined}
          />
        </label>
        <label className="firm-city">
          Commune
          {cities.length > 1 ? (
            <select
              name="city"
              value={value.city}
              onChange={(e) => set({ city: e.target.value }, true)}
            >
              <option value="" disabled>
                Choisir la localité…
              </option>
              {/* Une commune venue de Google sous un autre nom reste choisie. */}
              {[...(value.city && !cities.includes(value.city) ? [value.city] : []), ...cities].map(
                (c) => (
                  <option key={c}>{c}</option>
                ),
              )}
            </select>
          ) : (
            <input
              name="city"
              value={value.city}
              onChange={(e) => set({ city: e.target.value })}
              maxLength={100}
              autoComplete="address-level2"
              placeholder="Uccle"
            />
          )}
        </label>
        <label className="firm-country">
          Pays
          <select
            name="country"
            value={value.country}
            onChange={(e) => set({ country: e.target.value })}
            autoComplete="country"
          >
            {COUNTRIES.map(([code, name]) => (
              <option key={code} value={code}>
                {name}
              </option>
            ))}
          </select>
        </label>
      </div>
      {unknownCode ? (
        <p className="firm-check is-bad" role="status">
          Le code postal {value.postalCode} n'existe pas en Belgique.
        </p>
      ) : verified ? (
        <p className="firm-check is-ok" role="status">
          <CheckIcon /> Adresse trouvée par Google
        </p>
      ) : null}
    </div>
  );
}

/** Champ de recherche d'adresse, en liste déroulante accessible. */
function AddressSearch({
  onPick,
}: {
  onPick: (a: Address, placeId: string) => void;
}) {
  const [q, setQ] = useState("");
  const [items, setItems] = useState<Suggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [state, setState] = useState<"idle" | "busy" | "none" | "down">("idle");
  const session = useRef(newSession());
  const listId = useId();

  useEffect(() => {
    const query = q.trim();
    if (query.length < 3) {
      setItems([]);
      setState("idle");
      return;
    }
    const ctl = new AbortController();
    const t = setTimeout(() => {
      setState("busy");
      fetch(
        `/app/cabinet/adresse?q=${encodeURIComponent(query)}&s=${session.current}`,
        { signal: ctl.signal },
      )
        .then((r) => r.json())
        .then((d: { suggestions: Suggestion[]; unavailable?: boolean }) => {
          setItems(d.suggestions);
          setActive(d.suggestions.length ? 0 : -1);
          setState(d.unavailable ? "down" : d.suggestions.length ? "idle" : "none");
          setOpen(true);
        })
        .catch(() => {});
    }, 250);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [q]);

  async function pick(s: Suggestion) {
    setOpen(false);
    setQ(`${s.main}, ${s.secondary}`);
    const r = await fetch(
      `/app/cabinet/adresse?place=${encodeURIComponent(s.id)}&s=${session.current}`,
    );
    // La session Google se termine au choix d'une adresse.
    session.current = newSession();
    const d = (await r.json()) as {
      address: (Address & { placeId: string; complete: boolean }) | null;
    };
    if (!d.address) {
      setState("down");
      return;
    }
    const { placeId, complete, ...a } = d.address;
    onPick(a, placeId);
    setState(complete ? "idle" : "none");
  }

  return (
    <div className="firm-search">
      <label>
        Rechercher l'adresse
        <span className="firm-search-box">
          <SearchIcon />
          <input
            type="search"
            role="combobox"
            aria-expanded={open && items.length > 0}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
            value={q}
            placeholder="Rue, numéro et commune"
            autoComplete="off"
            onChange={(e) => {
              setQ(e.target.value);
              setOpen(true);
            }}
            onFocus={() => items.length && setOpen(true)}
            onBlur={() => setTimeout(() => setOpen(false), 150)}
            onKeyDown={(e) => {
              if (!open || !items.length) return;
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActive((i) => (i + 1) % items.length);
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive((i) => (i - 1 + items.length) % items.length);
              } else if (e.key === "Enter" && active >= 0) {
                // Entrée choisit l'adresse, sans envoyer la fiche.
                e.preventDefault();
                pick(items[active]);
              } else if (e.key === "Escape") setOpen(false);
            }}
          />
        </span>
      </label>
      {open && items.length > 0 && (
        <ul className="firm-suggestions" role="listbox" id={listId}>
          {items.map((s, i) => (
            <li
              key={s.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(s);
              }}
              onMouseEnter={() => setActive(i)}
            >
              <strong>{s.main}</strong>
              <small>{s.secondary}</small>
            </li>
          ))}
          <li className="firm-google" aria-hidden="true">
            Google
          </li>
        </ul>
      )}
      {state === "none" && q.trim().length >= 3 && (
        <p className="firm-help">
          Adresse introuvable ou sans numéro : complétez les champs ci-dessous.
        </p>
      )}
      {state === "down" && (
        <p className="firm-help">
          La recherche ne répond pas : saisissez l'adresse ci-dessous.
        </p>
      )}
    </div>
  );
}

function SearchIcon() {
  return (
    <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
      <circle cx="9" cy="9" r="6" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="m13.5 13.5 4 4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <path
        d="m3.5 8.5 3 3 6-7"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
