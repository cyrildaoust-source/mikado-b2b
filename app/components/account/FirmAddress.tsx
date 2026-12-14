import { useRef, useState } from "react";
import { COUNTRIES, type Address } from "../../domain/postal-address";
import { usePostalCities } from "../usePostalCities";
import { AddressSearch } from "../AddressSearch";
import { useT } from "../../i18n/react";
import { Input } from "~/components/ui/input";
import { NativeSelect } from "~/components/ui/native-select";

/**
 * Adresse du bureau en champs (Cyril, 04/12/2026) : rue et numéro, boîte, code
 * postal, commune et pays, la Belgique d'abord. Un code postal belge remplit
 * sa commune (ou en propose la liste) et un code inconnu est signalé.
 */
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
  // Code postal changé à la main : la commune suit. Celle de la fiche reste.
  const typed = useRef(false);
  const { cities, unknown } = usePostalCities(value.country, value.postalCode, (list) => {
    if (typed.current)
      setValue((v) =>
        list.includes(v.city) ? v : { ...v, city: list.length === 1 ? list[0] : "" },
      );
    typed.current = false;
  });
  // Une commune lue dans l'ancienne fiche sous un autre nom reste proposée.
  const options = value.city && !cities.includes(value.city) ? [value.city, ...cities] : cities;

  return (
    <div className="postal-address">
      <div className="postal-grid">
        <label className="postal-street">
          {t("Rue et numéro")}
          {/* Suggestions Google quand GOOGLE_MAPS_API_KEY est posée. */}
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
              typed.current = true;
              set({ postalCode: e.target.value });
            }}
            maxLength={12}
            inputMode={value.country === "BE" ? "numeric" : "text"}
            autoComplete="postal-code"
            placeholder={value.country === "BE" ? "1180" : undefined}
            aria-invalid={unknown || undefined}
          />
        </label>
        <label className="postal-city">
          {tx("Commune{v1}", { v1: cities.length > 1 ? (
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
              placeholder={value.country === "BE" ? t("Uccle") : undefined}
            />
          ) })}
        </label>
        <label className="postal-country">
          {t("Pays")}
          <NativeSelect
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
          </NativeSelect>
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
