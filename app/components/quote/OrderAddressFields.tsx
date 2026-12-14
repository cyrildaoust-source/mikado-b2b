import { useState } from "react";
import { COUNTRIES } from "../../domain/postal-address";
import {
  ORDER_ADDRESS_FIELDS as F,
  type OrderAddress,
} from "../../domain/order-address";
import {
  PHONE_EXAMPLE,
  PHONE_MESSAGE,
  ZIP_MESSAGE,
} from "../../domain/form-messages";
import { Champ } from "../form/Champ";
import { AddressSearch } from "../AddressSearch";
import { useT } from "../../i18n/react";

/**
 * Adresse de livraison demandée au moment de la commande (Cyril,
 * 13/12/2026), quand le devis a été préparé sans elle.
 *
 * Test complet du 14/12/2026 : le pays d'abord, puis la rue avec les
 * suggestions Google (limitées au pays choisi) qui remplissent code postal et
 * commune ; le téléphone est obligatoire, le livreur appelle avant de passer.
 * `defaults` reprend ce que le devis connaît déjà.
 */
export function OrderAddressFields({
  errors,
  intro,
  endpoint,
  defaults,
}: {
  errors: Record<string, string>;
  intro: string;
  /** Service de suggestions : l'outil par défaut, la page client sinon. */
  endpoint?: string;
  defaults?: Partial<OrderAddress>;
}) {
  const { t } = useT();
  const [country, setCountry] = useState(defaults?.countryCode || "BE");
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
          aide={t("Tapez le début de l'adresse et choisissez-la dans la liste.")}
          className="oa-street"
        >
          <AddressSearch
            name={F.address1}
            value={street}
            onChange={setStreet}
            onPick={(a) => {
              setStreet(a.address1);
              if (a.zip) setZip(a.zip);
              if (a.city) setCity(a.city);
              if (a.countryCode && COUNTRIES.some(([c]) => c === a.countryCode))
                setCountry(a.countryCode);
            }}
            endpoint={endpoint}
            country={country}
            autoComplete="shipping address-line1"
            placeholder={t("Exemple : Avenue Brugmann 12")}
            required
            dataAttrs={{
              "data-requis": t("Indiquez la rue et le numéro de la livraison, comme Avenue Brugmann 12."),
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
            inputMode="numeric"
            required
            maxLength={20}
            value={zip}
            onChange={(e) => setZip(e.currentTarget.value)}
            data-requis={t(ZIP_MESSAGE)}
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
            data-requis={t("Indiquez la commune de livraison, comme Uccle.")}
          />
        </Champ>
        <Champ
          label={t("Téléphone pour la livraison")}
          requis
          erreur={errors[F.phone]}
          aide={`${t("Le livreur vous appelle avant de passer.")} ${t(PHONE_EXAMPLE)}.`}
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
            data-requis={t("Indiquez un numéro de téléphone : le livreur vous appelle avant de passer.")}
            data-format={t(PHONE_MESSAGE)}
          />
        </Champ>
      </div>
    </fieldset>
  );
}
