import { Disclosure } from "../Disclosure";
import { useRef, type ReactNode } from "react";
import { Champ } from "../form/Champ";
import { ZIP_MESSAGE } from "../../domain/form-messages";
import { type QuoteState } from "../../domain/quote";
import { COUNTRIES } from "../../domain/postal-address";
import { usePostalCities } from "../usePostalCities";
import { AddressSearch } from "../AddressSearch";
import { useT } from "../../i18n/react";
import { Input } from "~/components/ui/input";
import { NativeSelect } from "~/components/ui/native-select";
import { Button } from "~/components/ui/button";

type QuoteAddress = QuoteState["shipping"];

export function AddressFields({
  value,
  onChange,
}: {
  value: QuoteAddress;
  onChange: (v: QuoteAddress) => void;
}) {
  const { t, tx } = useT();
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
      <Champ label={t("Entreprise")} facultatif aide={t("Pour une société.")}>
        <Input
          autoComplete="organization"
          maxLength={150}
          value={value.company}
          onChange={(e) => set("company", e.target.value)}
        />
      </Champ>
      <div className="postal-grid">
        <label className="postal-street">
          {t("Rue et numéro")}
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
            placeholder={t("Exemple : Avenue Brugmann 12")}
          />
        </label>
        <label className="postal-box">
          {t("Boîte, étage")}
          <Input
            autoComplete="address-line2"
            maxLength={150}
            value={value.address2}
            onChange={(e) => set("address2", e.target.value)}
          />
          <span className="champ-aide">{t("Exemple : bte 3")}</span>
        </label>
        <label className="postal-code">
          {t("Code postal")}
          <Input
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
            <NativeSelect value={value.city} onChange={(e) => set("city", e.target.value)}>
              <option value="" disabled>
                {t("Choisir la localité…")}
              </option>
              {(value.city && !cities.includes(value.city) ? [value.city, ...cities] : cities).map(
                (c) => (
                  <option key={c}>{c}</option>
                ),
              )}
            </NativeSelect>
          ) : (
            <Input
              autoComplete="address-level2"
              maxLength={150}
              value={value.city}
              onChange={(e) => set("city", e.target.value)}
            />
          ) })}
        </label>
        <label className="postal-country">
          {t("Pays")}
          <NativeSelect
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
          </NativeSelect>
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
  return (
    <Disclosure
      className="client-commande"
      defaultOpen={initialOpen}
      keepMounted
      title={t("Pour la commande")}
      aside={complete
        ? t("Adresse de livraison et facturation.")
        : t("Facultatif. Sinon demandée à la commande.")}
    >
      <div className="client-commande-corps">{children}</div>
    </Disclosure>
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
  admin?: boolean;
  onEdit: () => void;
  onSearch: () => void;
}) {
  const { t, tx } = useT();
  return (
    <>
      <div className="card-title">
        <h2>{t("Client")}</h2>
        <Button variant="link"
          type="button"
          disabled={disabled}
          onClick={s.client || !admin ? onEdit : onSearch}
        >
          {s.client ? t("Modifier") : admin ? t("Choisir un client") : t("Ajouter le client")}
        </Button>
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
                  : t("Avec l'adresse de livraison")
                : line(s.billing) || t("À compléter")}
            </p>
          </div>
        </>
      ) : (
        <>
          <p className="muted">
            {admin
              ? t("Client Shopify ou saisie directe.")
              : t("Coordonnées du client.")}
          </p>
          <Button variant="secondary" type="button" disabled={disabled} onClick={onEdit}>
            {t("Ajouter un nouveau client")}
          </Button>
        </>
      )}
    </>
  );
}
