import type { ReactNode } from "react";
import { screenLangNow, translateLead } from "../../i18n/core";
import { NumberField } from "./NumberField";
import { lineTotal, money, signedMoney, type Line } from "../../domain/quote";
import { safeImage } from "../QuoteDocument";
import { sized } from "../catalog/image";
import { isCataloguePrice } from "../../domain/pro";
import { useT } from "../../i18n/react";
import { LIBELLES } from "../../i18n/libelles";
import { RowMenu } from "../ui/RowMenu";

/**
 * Constat 5 : quantité, prix, remise et total restent visibles ; les gestes
 * rares (alternative, option, lot, déplacer, fiche, supprimer) passent dans le
 * menu ⋯ de la ligne. Constat 17 : la ligne montre le prix public seul, le
 * prix pro et la marge vivent dans le volet « Financier ».
 */
export function ProductRow({
  line: i,
  base,
  selected,
  onSelect,
  onChange,
  onRemove,
  option,
  priceLocked = false,
  onInfo,
  lead = null,
  actions,
  error,
}: {
  /** Gestes propres à la ligne, posés en tête du menu ⋯. */
  actions?: ReactNode;
  /** Erreur de validation de la ligne, dite sous la ligne (constat 14). */
  error?: string;
  /** Délai de la marque posé sur la fiche (« Délai marque : 4-5 semaines »). */
  lead?: string | null;
  /** Ouvre la fiche résumée du produit (photo, marque, dimensions, lien). */
  onInfo?: () => void;
  /** Compte architecte : prix du catalogue, sans remise ni saisie libre. */
  priceLocked?: boolean;
  /** Option rattachée à un produit : case « inclure », hors total sinon. */
  option?: { of: string; onToggle: (included: boolean) => void };
  line: Line;
  base?: Line;
  selected: boolean;
  onSelect?: () => void;
  onChange: (patch: Partial<Line>) => void;
  onRemove: () => void;
}) {
  const { t } = useT();
  // Produit du catalogue (variante Shopify, ou prix venu du catalogue en démo).
  const fromCatalogue = Boolean(i.variantId) || isCataloguePrice(i);
  const info = fromCatalogue ? onInfo : undefined;
  return (
    <div
      className={`product-row ${base ? "alternative-row" : ""}${
        option
          ? ` option-row${selected ? "" : " not-included"}`
          : selected
            ? " selected-row"
            : ""
      }`}
    >
      <div className="product-heading">
        {option && (
          <input
            type="checkbox"
            aria-label={t("Inclure l’option {name} dans le total", { name: i.name })}
            checked={selected}
            onChange={(e) => option.onToggle(e.target.checked)}
          />
        )}
        {onSelect && (
          <input
            type="radio"
            aria-label={t("Retenir {name}", { name: i.name })}
            checked={selected}
            onChange={onSelect}
          />
        )}
        {info ? (
          <button
            type="button"
            className="product-thumb-button"
            onClick={info}
            aria-label={t("Voir la fiche de {name}", { name: i.name })}
            tabIndex={-1}
          >
            {safeImage(i.image) ? (
              <img className="product-thumb" src={sized(safeImage(i.image), 160)} alt="" />
            ) : (
              <span className="product-placeholder" aria-hidden="true">
                ◇
              </span>
            )}
          </button>
        ) : safeImage(i.image) ? (
          <img className="product-thumb" src={sized(safeImage(i.image), 160)} alt="" />
        ) : (
          <span className="product-placeholder" aria-hidden="true">
            ◇
          </span>
        )}
        <div className="product-name">
          {info ? (
            <button
              type="button"
              className="product-name-button"
              onClick={info}
              title={t("Voir la fiche du produit")}
              tabIndex={-1}
            >
              {i.name}
            </button>
          ) : (
            <strong>{i.name}</strong>
          )}
          <span className="muted">
            {i.sku || (i.variantId ? t("Produit Shopify") : t("Ligne personnalisée"))}
          </span>
          {lead && <span className="line-lead">{translateLead(screenLangNow(), lead)}</span>}
          {base && (
            <span className="alternative-caption">
              {/* Écart de prix avec le premier choix. toujours signé et nommé : « 0,00 € HTVA
                  pour 2 unités » ne se comprenait pas (Cyril, 07/12/2026). */}
              {i.qty !== base.qty
                ? (i.qty > 1 ? t("{qty} unités · {v3} HTVA", { qty: i.qty, v3: money(lineTotal(i)) }) : t("{qty} unité · {v3} HTVA", { qty: i.qty, v3: money(lineTotal(i)) }))
                : t("{v1}{v2} HTVA vs premier choix", { v1: lineTotal(i) === lineTotal(base) ? "+" : "", v2: signedMoney(lineTotal(i) - lineTotal(base)) })}
            </span>
          )}
          {option && (
            <small className={selected ? "selection-label" : "muted"}>
              {selected ? t("Option incluse dans le total") : t("Option, hors total")}
            </small>
          )}
          {onSelect && (
            <small className={selected ? "selection-label" : "muted"}>
              {selected ? t("Retenu dans le devis") : t("Alternative non retenue")}
            </small>
          )}
        </div>
      </div>
      <label>
        <span className="field-label">{t(LIBELLES.quantite)}</span>
        <NumberField
          aria-label={t("Quantité {name}", { name: i.name })}
          type="number"
          min={1}
          max={10000}
          value={i.qty}
          onChange={(e) => onChange({ qty: Number(e.target.value) })}
        />
      </label>
      {priceLocked && isCataloguePrice(i) ? (
        <>
          <div className="line-fixed-price">
            <span className="field-label">{t(LIBELLES.prix)}</span>
            <span>{money(i.price)}</span>
          </div>
          <label>
            <span className="field-label">{t(LIBELLES.remise)}</span>
            <NumberField
              aria-label={t("Remise {name}", { name: i.name })}
              type="number"
              min={0}
              max={100}
              step={1}
              value={i.discount}
              onChange={(e) => onChange({ discount: Number(e.target.value) })}
            />
          </label>
        </>
      ) : priceLocked ? (
        <>
          <label>
            <span className="field-label">{t(LIBELLES.prix)}</span>
            <NumberField
              aria-label={t("Prix {name}", { name: i.name })}
              type="number"
              min={0}
              max={1000000}
              step=".01"
              value={i.price / 100}
              onChange={(e) =>
                onChange({
                  price: Math.round(Number(e.target.value) * 100),
                  priceConfirmed: true,
                })
              }
            />
          </label>
          <label>
            <span className="field-label">{t(LIBELLES.remise)}</span>
            <NumberField
              aria-label={t("Remise {name}", { name: i.name })}
              type="number"
              min={0}
              max={100}
              step={1}
              value={i.discount}
              onChange={(e) => onChange({ discount: Number(e.target.value) })}
            />
          </label>
        </>
      ) : (
        <>
          <label>
            <span className="field-label">{t(LIBELLES.prix)}</span>
            <NumberField
              aria-label={t("Prix {name}", { name: i.name })}
              type="number"
              min={0}
              max={1000000}
              step=".01"
              value={i.price / 100}
              onChange={(e) =>
                onChange({
                  price: Math.round(Number(e.target.value) * 100),
                  priceConfirmed: true,
                })
              }
            />
          </label>
          <label>
            <span className="field-label">{t(LIBELLES.remise)}</span>
            <NumberField
              aria-label={t("Remise {name}", { name: i.name })}
              type="number"
              min={0}
              max={100}
              step={1}
              value={i.discount}
              onChange={(e) => onChange({ discount: Number(e.target.value) })}
            />
          </label>
        </>
      )}
      <div className="line-amount">
        <span>{t(LIBELLES.total)}</span>
        <strong>{money(lineTotal(i))}</strong>
      </div>
      <RowMenu label={t("Autres actions pour {name}", { name: i.name })}>
        {actions}
        {info && (
          <button type="button" onClick={info}>
            {t(LIBELLES.voirFiche)}
          </button>
        )}
        <button type="button" className="row-menu-danger" onClick={onRemove}>
          {t(LIBELLES.supprimer)}
        </button>
      </RowMenu>
      {!fromCatalogue && (
        <div className="product-details">
          <details>
            <summary>{t("Description")}</summary>
            <label>
              {t("Description")}
              <textarea
                aria-label={t("Description {name}", { name: i.name })}
                value={i.detail}
                maxLength={4000}
                onChange={(e) => onChange({ detail: e.target.value })}
              />
            </label>
          </details>
        </div>
      )}
      {error && (
        <p className="product-row-error" role="alert">
          {t(error)}
        </p>
      )}
    </div>
  );
}
