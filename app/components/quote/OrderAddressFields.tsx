import { useState } from "react";
import { COUNTRIES, dialCode, postalCodeInput } from "../../domain/postal-address";
import {
  ORDER_ADDRESS_FIELDS as F,
  requiredAddressMessages,
  type OrderAddress,
} from "../../domain/order-address";
import { Champ } from "../form/Champ";
import { fillEmpty } from "../../domain/address";
import { AddressSearch } from "../AddressSearch";
import { useT } from "../../i18n/react";

export function OrderAddressFields({
  errors,
  intro,
  endpoint,
  defaults,
}: {
  errors: Record<string, string>;
  intro: string;
  endpoint?: string;
  defaults?: Partial<OrderAddress>;
}) {
  const { t } = useT();
  const [country, setCountry] = useState(defaults?.countryCode || "BE");
  const required = requiredAddressMessages(country);
  const prefix = dialCode(country);
  const [street, setStreet] = useState(defaults?.address1 ?? "");
  const [zip, setZip] = useState(defaults?.zip ?? "");
  const [city, setCity] = useState(defaults?.city ?? "");
  return (
    <fieldset className="order-address">
      <legend>{t("Adresse de livraison")}</legend>
      <p className="muted form-consigne">{intro}</p>
      <div className="order-address-grid">
        <Champ label={t("Pays")} requis className="oa-country">
          <select
            name={F.countryCode}
            autoComplete="shipping country"
            value={country}
            onChange={(e) => setCountry(e.currentTarget.value)}
          >
            {COUNTRIES.map(([c, n]) => (
              <option key={c} value={c}>
                {t(n)}
              </option>
            ))}
          </select>
        </Champ>
        <Champ
          label={t("Rue et numéro")}
          requis
          erreur={errors[F.address1]}
          className="oa-street"
        >
          <AddressSearch
            name={F.address1}
            value={street}
            onChange={setStreet}
            onPick={(a) => {
              setStreet(a.address1);
              const filled = fillEmpty({ zip, city }, a);
              setZip(filled.zip);
              setCity(filled.city);
            }}
            endpoint={endpoint}
            country={country}
            autoComplete="shipping address-line1"
            placeholder={country === "BE" ? t("Exemple : Avenue Brugmann 12") : undefined}
            required
            dataAttrs={{
              "data-requis": t(required.address1),
            }}
          />
        </Champ>
        <Champ label={t("Boîte, étage")} facultatif className="oa-box">
          <input
            name={F.address2}
            autoComplete="shipping address-line2"
            maxLength={150}
            defaultValue={defaults?.address2 ?? ""}
            placeholder={t("Exemple : bte 3")}
          />
        </Champ>
        <Champ label={t("Code postal")} requis erreur={errors[F.zip]} className="oa-zip">
          <input
            name={F.zip}
            autoComplete="shipping postal-code"
            {...postalCodeInput(country)}
            required
            maxLength={20}
            value={zip}
            onChange={(e) => setZip(e.currentTarget.value)}
            data-requis={t(required.zip)}
          />
        </Champ>
        <Champ label={t("Commune")} requis erreur={errors[F.city]} className="oa-city">
          <input
            name={F.city}
            autoComplete="shipping address-level2"
            required
            maxLength={150}
            value={city}
            onChange={(e) => setCity(e.currentTarget.value)}
            data-requis={t(required.city)}
          />
        </Champ>
        <Champ
          label={t("Téléphone")}
          requis
          erreur={errors[F.phone]}
          className="oa-phone"
        >
          <input
            name={F.phone}
            type="tel"
            autoComplete="tel"
            inputMode="tel"
            required
            maxLength={40}
            defaultValue={defaults?.phone ?? ""}
            data-telephone=""
            placeholder={country === "BE" ? t("Exemple : 0470 12 34 56") : prefix && `${prefix} …`}
            data-requis={t("Indiquez un numéro de téléphone.")}
            data-format={t(required.phone)}
          />
        </Champ>
      </div>
    </fieldset>
  );
}
