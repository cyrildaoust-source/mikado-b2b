import { screenLangNow, translateLead } from "../../i18n/core";
import { NumberField } from "./NumberField";
import { lineTotal, money, signedMoney, type Line } from "../../domain/quote";
import { safeImage } from "../QuoteDocument";
import { sized } from "../catalog/image";
import { ProPrice } from "../ProPrice";
import { LineMargin } from "./Margin";
import { isCataloguePrice, publicUnitPrice } from "../../domain/pro";
import { useT } from "../../i18n/react";
import { Input } from "~/components/ui/input";
import { Button } from "~/components/ui/button";
import { Textarea } from "~/components/ui/textarea";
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
}: {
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
  const { t, tx } = useT();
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
          <Input
            type="checkbox"
            aria-label={t("Inclure l’option {name} dans le total", { name: i.name })}
            checked={selected}
            onChange={(e) => option.onToggle(e.target.checked)}
          />
        )}
        {onSelect && (
          <Input
            type="radio"
            aria-label={t("Retenir {name}", { name: i.name })}
            checked={selected}
            onChange={onSelect}
          />
        )}
        {info ? (
          <Button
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
          </Button>
        ) : safeImage(i.image) ? (
          <img className="product-thumb" src={sized(safeImage(i.image), 160)} alt="" />
        ) : (
          <span className="product-placeholder" aria-hidden="true">
            ◇
          </span>
        )}
        <div className="product-name">
          {info ? (
            <Button
              type="button"
              className="product-name-button"
              onClick={info}
              title={t("Voir la fiche du produit")}
            >
              {i.name}
            </Button>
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
        <span className="field-label">{t("Quantité")}</span>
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
            <span className="field-label">{t("Prix HTVA")}</span>
            <span>{money(i.price)}</span>
          </div>
          <label>
            <span className="field-label">{tx("Remise {el}%", { el: <span className="remise-detail">{t("client")}{" "} </span> })}</span>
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
            <span className="field-label">{t("Prix HTVA")}</span>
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
            <span className="field-label">{tx("Remise {el}%", { el: <span className="remise-detail">{t("client")}{" "} </span> })}</span>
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
            <span className="field-label">{t("Prix HTVA")}</span>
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
            <span className="field-label">{t("Remise %")}</span>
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
        <span>{t("Total HTVA")}</span>
        <strong>{money(lineTotal(i))}</strong>
        {i.sourcePrice !== null && (
          <ProPrice always cents={publicUnitPrice(i) * i.qty} />
        )}
        {i.sourcePrice !== null && <LineMargin line={i} />}
      </div>
      <Button
        className="icon-button"
        aria-label={t("Retirer {name}", { name: i.name })}
        title={t("Retirer")}
        onClick={onRemove}
        type="button"
      >
        ×
      </Button>
      <div className="product-details">
        {/* Produit du catalogue : sa fiche résumée. Ligne libre : sa description. */}
        {info ? (
          <Button type="button" variant="link" className="product-info-open" onClick={info}>
            {t("Voir la fiche")}
          </Button>
        ) : fromCatalogue ? null : (
          <details>
            <summary>{t("Description")}</summary>
            <label>
              {t("Description")}
              <Textarea
                aria-label={t("Description {name}", { name: i.name })}
                value={i.detail}
                maxLength={4000}
                onChange={(e) => onChange({ detail: e.target.value })}
              />
            </label>
          </details>
        )}
      </div>
    </div>
  );
}
