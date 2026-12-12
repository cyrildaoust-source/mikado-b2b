import { useLayoutEffect, useRef } from "react";
import { NumberField } from "./NumberField";
import { lineTotal, money, signedMoney, type Line } from "../../domain/quote";
import { safeImage } from "../QuoteDocument";
import { sized } from "../catalog/image";
import { ProPrice } from "../ProPrice";
import { isCataloguePrice, publicUnitPrice } from "../../domain/pro";

/**
 * Lot du devis (Cyril, 04/12/2026) : une ligne avec son nom, sa quantité, sa
 * remise et son total, puis ses produits en retrait. Le lot se choisit comme
 * un produit : face à une alternative, il a son bouton radio.
 */
export function LotRow({
  line: lot,
  base,
  selected,
  onSelect,
  onChange,
  onRemove,
  onPartQty,
  onRemovePart,
  onAddPart,
  onPartInfo,
  adding = false,
  priceLocked = false,
}: {
  line: Line;
  /** Produit de référence quand le lot est une alternative. */
  base?: Line;
  selected: boolean;
  onSelect?: () => void;
  onChange: (patch: Partial<Line>) => void;
  onRemove: () => void;
  onPartQty: (id: string, qty: number) => void;
  onRemovePart: (id: string) => void;
  onAddPart: () => void;
  /** Fiche résumée d'un produit du lot. */
  onPartInfo?: (part: NonNullable<Line["parts"]>[number]) => void;
  /** Le catalogue est ouvert sur ce lot. */
  adding?: boolean;
  priceLocked?: boolean;
}) {
  const parts = lot.parts ?? [];
  const nameRef = useRef<HTMLTextAreaElement>(null);
  // Nom vidé puis abandonné : on reprend celui du premier produit.
  const fallbackName = parts[0]?.name || "Lot";
  // Hauteur du champ ajustée au texte : le nom long passe à la ligne.
  useLayoutEffect(() => {
    const el = nameRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [lot.name]);
  const catalogue = parts.filter(isCataloguePrice);
  const publicTotal = catalogue.reduce((n, p) => n + publicUnitPrice(p) * p.qty, 0) * lot.qty;
  return (
    <div
      className={`product-row lot-row${base ? " alternative-row" : ""}${
        selected ? " selected-row" : ""
      }`}
    >
      <div className="product-heading">
        {onSelect && (
          <input
            type="radio"
            aria-label={`Retenir ${lot.name}`}
            checked={selected}
            onChange={onSelect}
          />
        )}
        {safeImage(lot.image) ? (
          <img className="product-thumb" src={sized(safeImage(lot.image), 160)} alt="" />
        ) : (
          <span className="product-placeholder" aria-hidden="true">
            ◇
          </span>
        )}
        <div className="product-name">
          {/* Le nom se modifie en place, comme le nom d'une pièce : un toucher
              suffit, sans mode « renommer » qui pouvait se refermer pendant la
              saisie (Cyril, 06/12/2026). Il passe à la ligne sur téléphone. */}
          <textarea
            ref={nameRef}
            className="lot-name"
            aria-label="Nom du lot"
            rows={1}
            value={lot.name}
            maxLength={250}
            spellCheck={false}
            enterKeyHint="done"
            onChange={(e) => onChange({ name: e.target.value.replace(/\s*\n\s*/g, " ") })}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === "Escape") {
                e.preventDefault();
                e.currentTarget.blur();
              }
            }}
            onBlur={() => {
              if (!lot.name.trim()) onChange({ name: fallbackName });
            }}
          />
          <span className="lot-tags">
            <span className="lot-badge">
              Lot · {parts.length} produit{parts.length > 1 ? "s" : ""}
            </span>
            <button
              type="button"
              className="text-button lot-rename"
              onClick={() => {
                const el = nameRef.current;
                if (!el) return;
                el.focus();
                el.select();
              }}
            >
              Renommer
            </button>
          </span>
          {base && (
            <span className="alternative-caption">
              {/* Écart de prix avec le premier choix. toujours signé et nommé : « 0,00 € HTVA
                  pour 2 unités » ne se comprenait pas (Cyril, 07/12/2026). */}
              {lot.qty !== base.qty
                ? `${lot.qty} lot${lot.qty > 1 ? "s" : ""} · ${money(lineTotal(lot))} HTVA`
                : `${lineTotal(lot) === lineTotal(base) ? "+" : ""}${signedMoney(lineTotal(lot) - lineTotal(base))} HTVA par rapport au premier choix`}
            </span>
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
          aria-label={`Quantité ${lot.name}`}
          type="number"
          min={1}
          max={1000}
          value={lot.qty}
          onChange={(e) => onChange({ qty: Number(e.target.value) })}
        />
      </label>
      <div className="line-fixed-price">
        <span className="field-label">Prix HTVA</span>
        <span>{money(lot.price)}</span>
      </div>
      <label>
        <span className="field-label">{priceLocked ? <>Remise <span className="remise-detail">client </span>%</> : "Remise %"}</span>
        <NumberField
          aria-label={`Remise ${lot.name}`}
          type="number"
          min={0}
          max={100}
          step={1}
          value={lot.discount}
          onChange={(e) => onChange({ discount: Number(e.target.value) })}
        />
      </label>
      <div className="line-amount">
        <span>Total HTVA</span>
        <strong>{money(lineTotal(lot))}</strong>
        {/* Prix pro : seulement si tout le lot vient du catalogue. */}
        {catalogue.length > 0 && catalogue.length === parts.length && (
          <ProPrice always cents={publicTotal} />
        )}
      </div>
      <button
        className="icon-button"
        aria-label={`Retirer le lot ${lot.name}`}
        title="Retirer le lot"
        onClick={onRemove}
        type="button"
      >
        ×
      </button>
      <div className="lot-parts">
        {parts.map((p) => (
          <div className="lot-part" key={p.id}>
            <div className="lot-part-name">
              {onPartInfo && (p.variantId || p.sku) ? (
                <button
                  type="button"
                  className="product-name-button"
                  onClick={() => onPartInfo(p)}
                  title="Voir la fiche du produit"
                >
                  {p.name}
                </button>
              ) : (
                <span>{p.name}</span>
              )}
              <span className="muted">{p.sku || "Ligne personnalisée"}</span>
            </div>
            <label>
              <span className="field-label">Qté par lot</span>
              <NumberField
                aria-label={`Quantité ${p.name} dans le lot`}
                type="number"
                min={1}
                max={100}
                value={p.qty}
                onChange={(e) => onPartQty(p.id, Number(e.target.value))}
              />
            </label>
            <span className="lot-part-price">{money(p.price)}</span>
            <button
              className="icon-button"
              aria-label={`Retirer ${p.name} du lot`}
              title="Retirer du lot"
              onClick={() => onRemovePart(p.id)}
              type="button"
            >
              ×
            </button>
          </div>
        ))}
        <button
          type="button"
          className="add-action lot-add"
          aria-pressed={adding}
          onClick={onAddPart}
        >
          Ajouter un produit au lot
        </button>
      </div>
    </div>
  );
}
