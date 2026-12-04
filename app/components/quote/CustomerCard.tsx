import { useRef } from "react";
import { type QuoteState } from "../../domain/quote";
import { COUNTRIES } from "../../domain/postal-address";
import { usePostalCities } from "../usePostalCities";
import { AddressSearch } from "../AddressSearch";

type QuoteAddress = QuoteState["shipping"];

/**
 * Adresse de livraison ou de facturation du client, en champs comme celle du
 * bureau (Cyril, 04/12/2026) : rue et numéro, boîte, code postal, commune et
 * pays. Un code postal belge remplit sa commune ; un code inconnu est signalé.
 */
export function AddressFields({
  value,
  onChange,
}: {
  value: QuoteAddress;
  onChange: (v: QuoteAddress) => void;
}) {
  // La liste des communes arrive après la frappe : on part du dernier état.
  const latest = useRef(value);
  latest.current = value;
  const typed = useRef(false);
  const { cities, unknown } = usePostalCities(value.countryCode, value.zip, (list) => {
    const v = latest.current;
    if (typed.current && list.length === 1 && v.city !== list[0])
      onChange({ ...v, city: list[0] });
    typed.current = false;
  });
  const set = (k: keyof QuoteAddress, v: string) => onChange({ ...value, [k]: v });
  return (
    <div className="fields postal-address">
      <label>
        Entreprise
        <input
          autoComplete="organization"
          maxLength={150}
          value={value.company}
          onChange={(e) => set("company", e.target.value)}
        />
      </label>
      <div className="postal-grid">
        <label className="postal-street">
          Rue et numéro
          {/* Suggestions Google quand GOOGLE_MAPS_API_KEY est posée. */}
          <AddressSearch
            value={value.address1}
            onChange={(v) => set("address1", v)}
            onPick={(a) =>
              onChange({
                ...latest.current,
                address1: a.address1,
                zip: a.zip || latest.current.zip,
                city: a.city || latest.current.city,
                countryCode: a.countryCode || latest.current.countryCode,
              })
            }
            placeholder="Avenue Brugmann 12"
          />
        </label>
        <label className="postal-box">
          Boîte, étage
          <input
            autoComplete="address-line2"
            maxLength={150}
            placeholder="bte 3"
            value={value.address2}
            onChange={(e) => set("address2", e.target.value)}
          />
        </label>
        <label className="postal-code">
          Code postal
          <input
            autoComplete="postal-code"
            maxLength={20}
            inputMode={value.countryCode === "BE" ? "numeric" : "text"}
            aria-invalid={unknown || undefined}
            value={value.zip}
            onChange={(e) => {
              typed.current = true;
              set("zip", e.target.value);
            }}
          />
        </label>
        <label className="postal-city">
          Commune
          {cities.length > 1 ? (
            <select value={value.city} onChange={(e) => set("city", e.target.value)}>
              <option value="" disabled>
                Choisir la localité…
              </option>
              {(value.city && !cities.includes(value.city) ? [value.city, ...cities] : cities).map(
                (c) => (
                  <option key={c}>{c}</option>
                ),
              )}
            </select>
          ) : (
            <input
              autoComplete="address-level2"
              maxLength={150}
              value={value.city}
              onChange={(e) => set("city", e.target.value)}
            />
          )}
        </label>
        <label className="postal-country">
          Pays
          <select
            autoComplete="country"
            value={value.countryCode}
            onChange={(e) => set("countryCode", e.target.value)}
          >
            {!COUNTRIES.some(([c]) => c === value.countryCode) && (
              <option value={value.countryCode}>{value.countryCode}</option>
            )}
            {COUNTRIES.map(([c, n]) => (
              <option key={c} value={c}>
                {n}
              </option>
            ))}
          </select>
        </label>
      </div>
      {unknown && (
        <p className="postal-check" role="status">
          Le code postal {value.zip} n'existe pas en Belgique.
        </p>
      )}
    </div>
  );
}
const line = (a: QuoteState["shipping"]) =>
  [a.address1, a.address2, [a.zip, a.city].filter(Boolean).join(" ")]
    .filter(Boolean)
    .join(", ") || "Adresse à compléter";

export function CustomerCard({
  state: s,
  onEdit,
  onSearch,
  disabled = false,
}: {
  state: QuoteState;
  disabled?: boolean;
  onEdit: () => void;
  onSearch: () => void;
}) {
  return (
    <>
      <div className="card-title">
        <h2>Client</h2>
        <button
          className="text-button"
          type="button"
          disabled={disabled}
          onClick={s.client ? onEdit : onSearch}
        >
          {s.client ? "Modifier" : "Choisir un client"}
        </button>
      </div>
      {s.client ? (
        <>
          <strong>{s.client}</strong>
          {s.contact && s.contact !== s.client && <p>{s.contact}</p>}
          {s.email && <p className="muted">{s.email}</p>}
          {s.customerVat && <p className="muted">N° TVA : {s.customerVat}</p>}
          <div className="address-summary">
            <h3>Livraison</h3>
            <p>{line(s.shipping)}</p>
            <h3>Facturation</h3>
            <p>
              {s.billingSame ? "Identique à la livraison" : line(s.billing)}
            </p>
          </div>
        </>
      ) : (
        <>
          <p className="muted">Choisissez un client Shopify ou saisissez ses coordonnées directement pour ce devis.</p>
          <button type="button" disabled={disabled} onClick={onEdit}>
            Ajouter un nouveau client
          </button>
        </>
      )}
    </>
  );
}
