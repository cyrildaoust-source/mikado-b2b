import { COUNTRIES } from "../../domain/postal-address";
import { ORDER_ADDRESS_FIELDS as F } from "../../domain/order-address";
import {
  PHONE_EXAMPLE,
  PHONE_MESSAGE,
  ZIP_MESSAGE,
} from "../../domain/form-messages";
import { Champ } from "../form/Champ";
import { useT } from "../../i18n/react";

/**
 * Adresse de livraison demandée au moment de la commande (Cyril,
 * 13/12/2026), quand le devis a été préparé sans elle. Champs simples, sans
 * recherche : la page du client est publique.
 */
export function OrderAddressFields({
  errors,
  intro,
}: {
  errors: Record<string, string>;
  intro: string;
}) {
  const { t: tt } = useT();
  const { t } = useT();
  return (
    <fieldset className="order-address">
      <legend>{t("Adresse de livraison")}</legend>
      <p className="muted form-consigne">{intro}</p>
      <div className="order-address-grid">
        <Champ
          label={tt("Rue et numéro")}
          requis
          erreur={errors[F.address1]}
          aide={tt("Exemple : Avenue Brugmann 12")}
        >
          <input
            name={F.address1}
            autoComplete="shipping address-line1"
            required
            maxLength={150}
            data-requis={t("Indiquez la rue et le numéro de la livraison, comme Avenue Brugmann 12.")}
          />
        </Champ>
        <Champ label={tt("Boîte, étage")} facultatif aide={tt("Exemple : bte 3")}>
          <input
            name={F.address2}
            autoComplete="shipping address-line2"
            maxLength={150}
          />
        </Champ>
        <Champ
          label={tt("Code postal")}
          requis
          erreur={errors[F.zip]}
          aide={tt("Exemple : 1180")}
        >
          <input
            name={F.zip}
            autoComplete="shipping postal-code"
            inputMode="numeric"
            required
            maxLength={20}
            data-requis={t(ZIP_MESSAGE)}
          />
        </Champ>
        <Champ
          label={tt("Commune")}
          requis
          erreur={errors[F.city]}
          aide={tt("Exemple : Uccle")}
        >
          <input
            name={F.city}
            autoComplete="shipping address-level2"
            required
            maxLength={150}
            data-requis={t("Indiquez la commune de livraison, comme Uccle.")}
          />
        </Champ>
        <Champ label={tt("Pays")} requis>
          <select
            name={F.countryCode}
            autoComplete="shipping country"
            defaultValue="BE"
          >
            {COUNTRIES.map(([c, n]) => (
              <option key={c} value={c}>
                {t(n)}
              </option>
            ))}
          </select>
        </Champ>
        <Champ
          label={tt("Téléphone sur place")}
          facultatif
          erreur={errors[F.phone]}
          aide={`${t("Prévenu avant la livraison.")} ${t(PHONE_EXAMPLE)}.`}
        >
          <input
            name={F.phone}
            type="tel"
            autoComplete="tel"
            maxLength={40}
            data-chiffres="8"
            data-format={t(PHONE_MESSAGE)}
          />
        </Champ>
      </div>
    </fieldset>
  );
}
