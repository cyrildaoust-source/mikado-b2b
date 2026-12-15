import { useLayoutEffect, useRef, type ReactNode } from "react";
import { NumberField } from "./NumberField";
import { lineTotal, money, signedMoney, type Line } from "../../domain/quote";
import { ProductThumb } from "./ProductThumb";
import { ProPrice } from "../ProPrice";
import { useMarginsVisible } from "./Margin";
import { isCataloguePrice, publicUnitPrice } from "../../domain/pro";
import { useT } from "../../i18n/react";
import { Textarea } from "~/components/ui/textarea";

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
  menu = null,
  readOnly = false,
}: {
  /** Menu « … » du lot (alternative, option, retirer). */
  menu?: ReactNode;
  /** Devis figé : ni retrait, ni ajout, ni renommage (défaut 29). */
  readOnly?: boolean;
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
  const { t, tx } = useT();
  const margins = useMarginsVisible();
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
            aria-label={t("Retenir {name}", { name: lot.name })}
            checked={selected}
            onChange={onSelect}
          />
        )}
        <ProductThumb image={lot.image} />
        <div className="product-name">
          {/* Le nom se modifie en place, comme le nom d'une pièce : un toucher
              suffit, sans mode « renommer » qui pouvait se refermer pendant la
              saisie (Cyril, 06/12/2026). Il passe à la ligne sur téléphone. */}
          <Textarea
            ref={nameRef}
            className="lot-name"
            aria-label={t("Nom du lot")}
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
              {(parts.length > 1 ? tx("Lot · {length} produits", { length: parts.length }) : tx("Lot · {length} produit", { length: parts.length }))}
            </span>
            {!readOnly && <button
              type="button"
              className="text-button lot-rename"
              onClick={() => {
                const el = nameRef.current;
                if (!el) return;
                el.focus();
                el.select();
              }}
            >
              {t("Renommer")}
            </button>}
          </span>
          {base && (
            <span className="alternative-caption">
              {/* Écart de prix avec le premier choix. toujours signé et nommé : « 0,00 € HTVA
                  pour 2 unités » ne se comprenait pas (Cyril, 07/12/2026). */}
              {lot.qty !== base.qty
                ? (lot.qty > 1 ? t("{qty} lots · {v3} HTVA", { qty: lot.qty, v3: money(lineTotal(lot)) }) : t("{qty} lot · {v3} HTVA", { qty: lot.qty, v3: money(lineTotal(lot)) }))
                : t("{v1}{v2} HTVA vs premier choix", { v1: lineTotal(lot) === lineTotal(base) ? "+" : "", v2: signedMoney(lineTotal(lot) - lineTotal(base)) })}
            </span>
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
          className="text-right tabular-nums"
          aria-label={t("Quantité {name}", { name: lot.name })}
          type="number"
          min={1}
          max={1000}
          value={lot.qty}
          onChange={(e) => onChange({ qty: Number(e.target.value) })}
        />
      </label>
      <div className="line-fixed-price">
        <span className="field-label">{t("Prix HTVA")}</span>
        <span>{money(lot.price)}</span>
      </div>
      <label>
        <span className="field-label">{priceLocked ? <>{tx("Remise {el}%", { el: <span className="remise-detail">{t("client")}{" "} </span> })}</> : t("Remise %")}</span>
        <NumberField
          className="text-right tabular-nums"
          aria-label={t("Remise {name}", { name: lot.name })}
          type="number"
          min={0}
          max={100}
          step={1}
          value={lot.discount}
          onChange={(e) => onChange({ discount: Number(e.target.value) })}
        />
      </label>
      <div className="line-amount">
        <span>{t("Total HTVA")}</span>
        <strong>{money(lineTotal(lot))}</strong>
        {/* Prix pro : seulement si tout le lot vient du catalogue. */}
        {margins && catalogue.length > 0 && catalogue.length === parts.length && (
          <ProPrice always cents={publicTotal} />
        )}
      </div>
      {readOnly ? (
        <span aria-hidden="true" className="line-menu-slot" />
      ) : (
        menu ?? (
          <button
            className="icon-button"
            aria-label={t("Retirer le lot {name}", { name: lot.name })}
            title={t("Retirer le lot")}
            onClick={onRemove}
            type="button"
          >
            ×
          </button>
        )
      )}
      <div className="lot-parts">
        {parts.map((p) => (
          <div className="lot-part" key={p.id}>
            <div className="lot-part-name">
              {onPartInfo && (p.variantId || p.sku) ? (
                <button
                  type="button"
                  className="product-name-button"
                  onClick={() => onPartInfo(p)}
                  title={t("Voir la fiche du produit")}
                >
                  {p.name}
                </button>
              ) : (
                <span>{p.name}</span>
              )}
              <span className="muted">{p.sku || t("Ligne personnalisée")}</span>
            </div>
            <label>
              <span className="field-label">{t("Qté par lot")}</span>
              <NumberField
                className="text-right tabular-nums"
                aria-label={t("Quantité {name} dans le lot", { name: p.name })}
                type="number"
                min={1}
                max={100}
                value={p.qty}
                onChange={(e) => onPartQty(p.id, Number(e.target.value))}
              />
            </label>
            <span className="lot-part-price">{money(p.price)}</span>
            {!readOnly && <button
              className="icon-button"
              aria-label={t("Retirer {name} du lot", { name: p.name })}
              title={t("Retirer du lot")}
              onClick={() => onRemovePart(p.id)}
              type="button"
            >
              ×
            </button>}
          </div>
        ))}
        {!readOnly && (
          <button
            type="button"
            className="add-action lot-add"
            aria-pressed={adding}
            onClick={onAddPart}
          >
            {t("Ajouter un produit au lot")}
          </button>
        )}
      </div>
    </div>
  );
}
