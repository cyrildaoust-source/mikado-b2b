import { useRef, useState } from "react";
import { COUNTRIES, type Address } from "../../domain/postal-address";
import { usePostalCities } from "../usePostalCities";
import { AddressSearch } from "../AddressSearch";
import type { Vars } from "../../i18n/core";
import { useT } from "../../i18n/react";
import { Input } from "~/components/ui/input";
import { NativeSelect } from "~/components/ui/native-select";

export function FirmAddress({
  initial,
  autoFocus,
  checkingCity,
  onPending,
  issue,
}: {
  initial: Address;
  autoFocus?: boolean;
  checkingCity?: boolean;
  onPending?: (pending: boolean) => void;
  issue?: { message: string; vars?: Vars } | null;
}) {
  const { t, tx } = useT();
  const [value, setValue] = useState(initial);
  const set = (patch: Partial<Address>) => setValue((v) => ({ ...v, ...patch }));
  const typed = useRef(false);
  const { cities, unknown } = usePostalCities(value.country, value.postalCode, (list) => {
    if (typed.current && list.length === 1)
      setValue((v) => v.city ? v : { ...v, city: list[0] });
    typed.current = false;
  }, onPending);
  const options = value.city && !cities.includes(value.city) ? [value.city, ...cities] : cities;

  return (
    <div className="postal-address">
      <div className="postal-grid">
        <label className="postal-street">
          {t("Rue et numéro")}
          <AddressSearch
            name="street"
            value={value.street}
            onChange={(street) => set({ street })}
            onPick={(a) =>
              set({
                street: a.address1,
                postalCode: a.zip || value.postalCode,
                city: a.city || value.city,
                country: a.countryCode || value.country,
              })
            }
            autoFocus={autoFocus}
            placeholder={t("Avenue Brugmann 12")}
          />
        </label>
        <label className="postal-box">
          {t("Boîte")}
          <Input
            name="box"
            value={value.box}
            onChange={(e) => set({ box: e.target.value })}
            maxLength={20}
            autoComplete="address-line2"
          />
        </label>
        <label className="postal-code">
          {t("Code postal")}
          <Input
            name="postalCode"
            value={value.postalCode}
            onChange={(e) => {
              const postalCode = e.target.value;
              typed.current = value.country === "BE" && postalCode.trim() !== value.postalCode.trim();
              set({ postalCode, city: typed.current ? "" : value.city });
            }}
            maxLength={12}
            inputMode={value.country === "BE" ? "numeric" : "text"}
            autoComplete="postal-code"
            placeholder={value.country === "BE" ? "1180" : undefined}
            aria-invalid={unknown || undefined}
          />
        </label>
        <label className="postal-city">
          {tx("Commune{v1}", { v1: !checkingCity && cities.length > 1 ? (
            <NativeSelect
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
            </NativeSelect>
          ) : (
            <Input
              name="city"
              value={value.city}
              onChange={(e) => set({ city: e.target.value })}
              maxLength={100}
              autoComplete="address-level2"
              aria-busy={checkingCity || undefined}
              placeholder={
                checkingCity ? t("Vérification…")
                  : value.country === "BE" && !value.postalCode ? t("Uccle") : undefined
              }
            />
          ) })}
        </label>
        <label className="postal-country">
          {t("Pays")}
          <NativeSelect
            name="country"
            value={value.country}
            onChange={(e) => {
              typed.current = false;
              set({ country: e.target.value });
            }}
            autoComplete="country"
          >
            {COUNTRIES.map(([code, name]) => (
              <option key={code} value={code}>
                {name}
              </option>
            ))}
          </NativeSelect>
        </label>
      </div>
      {issue ? <p role="alert" className="error">{t(issue.message, issue.vars)}</p> : unknown && (
        <p className="postal-check" role="status">
          {tx("Le code postal {postalCode} n'existe pas en Belgique.", { postalCode: value.postalCode })}
        </p>
      )}
    </div>
  );
}
