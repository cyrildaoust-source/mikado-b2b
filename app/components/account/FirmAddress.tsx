import { useRef, useState } from "react";
import { fillEmpty } from "../../domain/address";
import { COUNTRIES, postalCodeInput, type Address } from "../../domain/postal-address";
import { usePostalCities } from "../usePostalCities";
import { AddressSearch } from "../AddressSearch";
import { useT } from "../../i18n/react";

export function FirmAddress({
  initial,
  autoFocus,
}: {
  initial: Address;
  autoFocus?: boolean;
}) {
  const { t, tx } = useT();
  const [value, setValue] = useState(initial);
  const set = (patch: Partial<Address>) => setValue((v) => ({ ...v, ...patch }));
  const typed = useRef(false);
  const { cities, unknown } = usePostalCities(value.country, value.postalCode, (list) => {
    if (typed.current)
      setValue((v) =>
        list.includes(v.city) ? v : { ...v, city: list.length === 1 ? list[0] : "" },
      );
    typed.current = false;
  });
  const options = value.city && !cities.includes(value.city) ? [value.city, ...cities] : cities;

  return (
    <div className="postal-address">
      <div className="postal-grid">
        <label className="postal-country">
          {t("Pays")}
          <select
            name="country"
            value={value.country}
            onChange={(e) => set({ country: e.target.value })}
            autoComplete="country"
          >
            {COUNTRIES.map(([code, name]) => (
              <option key={code} value={code}>
                {t(name)}
              </option>
            ))}
          </select>
        </label>
        <label className="postal-street">
          {t("Rue et numéro")}
          <AddressSearch
            name="street"
            country={value.country}
            value={value.street}
            onChange={(street) => set({ street })}
            onPick={(a) => {
              const { zip, city } = fillEmpty({ zip: value.postalCode, city: value.city }, a);
              set({ street: a.address1, postalCode: zip, city });
            }}
            autoFocus={autoFocus}
            placeholder={value.country === "BE" ? t("Avenue Brugmann 12") : undefined}
          />
        </label>
        <label className="postal-box">
          {t("Boîte")}
          <input
            name="box"
            value={value.box}
            onChange={(e) => set({ box: e.target.value })}
            maxLength={20}
            autoComplete="address-line2"
          />
        </label>
        <label className="postal-code">
          {t("Code postal")}
          <input
            name="postalCode"
            value={value.postalCode}
            onChange={(e) => {
              typed.current = true;
              set({ postalCode: e.target.value });
            }}
            maxLength={12}
            {...postalCodeInput(value.country)}
            autoComplete="postal-code"
            aria-invalid={unknown || undefined}
          />
        </label>
        <label className="postal-city">
          {tx("Commune{v1}", { v1: cities.length > 1 ? (
            <select
              name="city"
              value={value.city}
              onChange={(e) => set({ city: e.target.value })}
            >
              <option value="" disabled>
                {t("Choisir la localité…")}
              </option>
              {options.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          ) : (
            <input
              name="city"
              value={value.city}
              onChange={(e) => set({ city: e.target.value })}
              maxLength={100}
              autoComplete="address-level2"
              placeholder={value.country === "BE" ? t("Uccle") : undefined}
            />
          ) })}
        </label>
      </div>
      {unknown && (
        <p className="postal-check" role="status">
          {tx("Le code postal {postalCode} n'existe pas en Belgique.", { postalCode: value.postalCode })}
        </p>
      )}
    </div>
  );
}
