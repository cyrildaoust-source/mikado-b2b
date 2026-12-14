import { useRef, useState, type ReactNode } from "react";
import { Champ } from "../form/Champ";
import { ZIP_MESSAGE } from "../../domain/form-messages";
import { type QuoteState } from "../../domain/quote";
import { COUNTRIES } from "../../domain/postal-address";
import { usePostalCities } from "../usePostalCities";
import { AddressSearch } from "../AddressSearch";
import { useT } from "../../i18n/react";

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
  const { t, tx } = useT();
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
      <Champ label={t("Entreprise")} facultatif aide={t("Si la livraison se fait au nom d'une société.")}>
        <input
          autoComplete="organization"
          maxLength={150}
          value={value.company}
          onChange={(e) => set("company", e.target.value)}
        />
      </Champ>
      <div className="postal-grid">
        <label className="postal-street">
          {t("Rue et numéro")}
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
          />
          <span className="champ-aide">{t("Exemple : Avenue Brugmann 12")}</span>
        </label>
        <label className="postal-box">
          {t("Boîte, étage")}
          <input
            autoComplete="address-line2"
            maxLength={150}
            value={value.address2}
            onChange={(e) => set("address2", e.target.value)}
          />
          <span className="champ-aide">{t("Exemple : bte 3")}</span>
        </label>
        <label className="postal-code">
          {t("Code postal")}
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
          {tx("Commune{v1}", { v1: cities.length > 1 ? (
            <select value={value.city} onChange={(e) => set("city", e.target.value)}>
              <option value="" disabled>
                {t("Choisir la localité…")}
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
          ) })}
        </label>
        <label className="postal-country">
          {t("Pays")}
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
          {tx("Le code postal {zip} n'existe pas en Belgique. {ZIP_MESSAGE}", { zip: value.zip, ZIP_MESSAGE: t(ZIP_MESSAGE) })}
        </p>
      )}
    </div>
  );
}
const line = (a: QuoteState["shipping"]) =>
  [a.address1, a.address2, [a.zip, a.city].filter(Boolean).join(" ")]
    .filter(Boolean)
    .join(", ");

/**
 * Ce qui sert à la commande (Cyril, 13/12/2026) : téléphone, livraison et
 * facturation, repliés tant qu'ils sont vides. Le devis se prépare sans.
 */
export function ForOrder({
  initialOpen,
  complete,
  children,
}: {
  initialOpen: boolean;
  complete: boolean;
  children: ReactNode;
}) {
  const { t } = useT();
  const [open, setOpen] = useState(initialOpen);
  return (
    <details
      className="client-commande"
      open={open}
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>
        <h3>{t("Pour la commande")}</h3>
        <span className="muted">
          {complete
            ? t("Adresse de livraison et facturation.")
            : t("Facultatif pour le devis. L'adresse de livraison est demandée au moment de la commande : votre client la donne en acceptant en ligne, ou vous la saisissez en commandant. Vous pouvez aussi l'ajouter dès maintenant.")}
        </span>
      </summary>
      <div className="client-commande-corps">{children}</div>
    </details>
  );
}

export function CustomerCard({
  state: s,
  onEdit,
  onSearch,
  disabled = false,
  admin = false,
}: {
  state: QuoteState;
  disabled?: boolean;
  /** Équipe Mikado : recherche dans les clients Shopify. Un architecte saisit son client. */
  admin?: boolean;
  onEdit: () => void;
  onSearch: () => void;
}) {
  const { t, tx } = useT();
  return (
    <>
      <div className="card-title">
        <h2>{t("Client")}</h2>
        <button
          className="text-button"
          type="button"
          disabled={disabled}
          onClick={s.client || !admin ? onEdit : onSearch}
        >
          {s.client ? t("Modifier") : admin ? t("Choisir un client") : t("Ajouter le client")}
        </button>
      </div>
      {s.client ? (
        <>
          <strong>{s.client}</strong>
          {s.contact && s.contact !== s.client && <p>{s.contact}</p>}
          {s.email && <p className="muted">{s.email}</p>}
          {s.customerVat && <p className="muted">{tx("N° TVA : {customerVat}", { customerVat: s.customerVat })}</p>}
          <div className="address-summary">
            <h3>{t("Livraison")}</h3>
            <p className={line(s.shipping) ? undefined : "a-la-commande"}>
              {line(s.shipping) || t("Demandée au moment de la commande")}
            </p>
            <h3>{t("Facturation")}</h3>
            <p>
              {s.billingSame
                ? line(s.shipping)
                  ? t("Identique à la livraison")
                  : t("Avec l'adresse de livraison, à la commande")
                : line(s.billing) || t("À compléter")}
            </p>
          </div>
        </>
      ) : (
        <>
          <p className="muted">
            {admin
              ? t("Choisissez un client Shopify ou saisissez ses coordonnées directement pour ce devis.")
              : t("Saisissez les coordonnées de votre client pour ce devis.")}
          </p>
          <button type="button" disabled={disabled} onClick={onEdit}>
            {t("Ajouter un nouveau client")}
          </button>
        </>
      )}
    </>
  );
}
