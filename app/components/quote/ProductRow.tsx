import { NumberField } from "./NumberField";
import { lineTotal, money, signedMoney, type Line } from "../../domain/quote";
import { safeImage } from "../QuoteDocument";
import { sized } from "../catalog/image";
import { ProPrice } from "../ProPrice";
import { LineMargin } from "./Margin";
import { isCataloguePrice, publicUnitPrice } from "../../domain/pro";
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
            aria-label={`Inclure l’option ${i.name} dans le total`}
            checked={selected}
            onChange={(e) => option.onToggle(e.target.checked)}
          />
        )}
        {onSelect && (
          <input
            type="radio"
            aria-label={`Retenir ${i.name}`}
            checked={selected}
            onChange={onSelect}
          />
        )}
        {info ? (
          <button
            type="button"
            className="product-thumb-button"
            onClick={info}
            aria-label={`Voir la fiche de ${i.name}`}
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
              title="Voir la fiche du produit"
            >
              {i.name}
            </button>
          ) : (
            <strong>{i.name}</strong>
          )}
          <span className="muted">
            {i.sku || (i.variantId ? "Produit Shopify" : "Ligne personnalisée")}
          </span>
          {lead && <span className="line-lead">{lead}</span>}
          {base && (
            <span className="alternative-caption">
              {/* Écart de prix avec le premier choix. toujours signé et nommé : « 0,00 € HTVA
                  pour 2 unités » ne se comprenait pas (Cyril, 07/12/2026). */}
              {i.qty !== base.qty
                ? `${i.qty} unité${i.qty > 1 ? "s" : ""} · ${money(lineTotal(i))} HTVA`
                : `${lineTotal(i) === lineTotal(base) ? "+" : ""}${signedMoney(lineTotal(i) - lineTotal(base))} HTVA par rapport au premier choix`}
            </span>
          )}
          {option && (
            <small className={selected ? "selection-label" : "muted"}>
              {selected ? "Option incluse dans le total" : "Option, hors total"}
            </small>
          )}
          {onSelect && (
            <small className={selected ? "selection-label" : "muted"}>
              {selected ? "Retenu dans le devis" : "Alternative non retenue"}
            </small>
          )}
        </div>
      </div>
      <label>
        <span className="field-label">Quantité</span>
        <NumberField
          aria-label={`Quantité ${i.name}`}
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
            <span className="field-label">Prix HTVA</span>
            <span>{money(i.price)}</span>
          </div>
          <label>
            <span className="field-label">Remise <span className="remise-detail">client </span>%</span>
            <NumberField
              aria-label={`Remise ${i.name}`}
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
            <span className="field-label">Prix HTVA</span>
            <NumberField
              aria-label={`Prix ${i.name}`}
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
            <span className="field-label">Remise <span className="remise-detail">client </span>%</span>
            <NumberField
              aria-label={`Remise ${i.name}`}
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
            <span className="field-label">Prix HTVA</span>
            <NumberField
              aria-label={`Prix ${i.name}`}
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
            <span className="field-label">Remise %</span>
            <NumberField
              aria-label={`Remise ${i.name}`}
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
        <span>Total HTVA</span>
        <strong>{money(lineTotal(i))}</strong>
        {i.sourcePrice !== null && (
          <ProPrice always cents={publicUnitPrice(i) * i.qty} />
        )}
        {i.sourcePrice !== null && <LineMargin line={i} />}
      </div>
      <button
        className="icon-button"
        aria-label={`Retirer ${i.name}`}
        title="Retirer"
        onClick={onRemove}
        type="button"
      >
        ×
      </button>
      <div className="product-details">
        {/* Produit du catalogue : sa fiche résumée. Ligne libre : sa description. */}
        {info ? (
          <button type="button" className="text-button product-info-open" onClick={info}>
            Voir la fiche
          </button>
        ) : fromCatalogue ? null : (
          <details>
            <summary>Description</summary>
            <label>
              Description
              <textarea
                aria-label={`Description ${i.name}`}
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
