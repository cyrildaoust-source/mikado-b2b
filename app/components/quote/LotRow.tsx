import { Toggle } from "~/components/ui/toggle";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { DecimalField, NumberField } from "./NumberField";
import { lineTotal, type Line } from "../../domain/quote";
import { onShopifyCdn, sized } from "../catalog/image";
import { useT } from "../../i18n/react";
import { LIBELLES } from "../../i18n/libelles";
import { DropdownMenuItem, TooltipButton } from "../ui/DeferredMenu";
import { RowMenu } from "../ui/RowMenu";
import { manualCaption } from "../../domain/manual-display";
import { isManualLine, ManualIcon } from "./ManualLineVisuals";
import { ManualVisual } from "./ManualVisual";
import { VariantRadioItem } from "../ui/variant-radio-group";
import { Textarea } from "~/components/ui/textarea";

export function LotRow({
  line: lot,
  base,
  selected,
  hasAlternatives,
  onChange,
  onRemove,
  onPartQty,
  onRemovePart,
  onAddPart,
  onPartInfo,
  adding = false,
  actions,
  disabled,
  error,
}: {
  /** Gestes du lot, posés en tête du menu ⋯ (constat 5). */
  actions?: ReactNode;
  disabled?: boolean;
  /** Erreur de validation du lot, dite sous la ligne (constat 14). */
  error?: string;
  line: Line;
  base?: Line;
  selected: boolean;
  hasAlternatives: boolean;
  onChange: (patch: Partial<Line>) => void;
  onRemove: () => void;
  onPartQty: (id: string, qty: number) => void;
  onRemovePart: (id: string) => void;
  onAddPart: () => void;
  onPartInfo?: (part: NonNullable<Line["parts"]>[number]) => void;
  adding?: boolean;
}) {
  const { t, tx, money, signedMoney, lang } = useT();
  const parts = lot.parts ?? [];
  const nameRef = useRef<HTMLTextAreaElement>(null);
  const fallbackName = parts[0]?.name || "Lot";
  useLayoutEffect(() => {
    const el = nameRef.current;

    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [lot.name]);
  const image = lot.image && onShopifyCdn(lot.image) ? sized(lot.image, 160) : "";

  return (
    <div
      className={`product-row lot-row${base ? " alternative-row" : ""}${
        selected ? " selected-row" : ""
      }`}
    >
      <div className="product-heading">
        {hasAlternatives && (
          <VariantRadioItem
            value={lot.id}
            aria-label={t("Retenir {name}", { name: lot.name })}
          />
        )}
        {parts[0]?.manualPhoto || parts[0]?.manualColor ? (
          <ManualVisual line={parts[0]} className="product-thumb" />
        ) : image ? (
          <img className="product-thumb" src={image} alt="" />
        ) : parts[0] && isManualLine(parts[0]) ? (
          <ManualIcon line={parts[0]} />
        ) : (
          <span className="product-placeholder" aria-hidden="true">
            ◇
          </span>
        )}
        <div className="product-name">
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
              {t("Renommer")}
            </button>
          </span>
          {base && (
            <span className="alternative-caption">
              {lot.qty !== base.qty
                ? (lot.qty > 1 ? t("{qty} lots · {v3} HTVA", { qty: lot.qty, v3: money(lineTotal(lot)) }) : t("{qty} lot · {v3} HTVA", { qty: lot.qty, v3: money(lineTotal(lot)) }))
                : t("{v1}{v2} HTVA vs premier choix", { v1: lineTotal(lot) === lineTotal(base) ? "+" : "", v2: signedMoney(lineTotal(lot) - lineTotal(base)) })}
            </span>
          )}
          {hasAlternatives && (
            <small className={selected ? "selection-label" : "muted"}>
              {selected ? t("Retenu dans le devis") : t("Variante non retenue")}
            </small>
          )}
        </div>
      </div>
      <label>
        <span className="field-label">{t(LIBELLES.quantite)}</span>
        <NumberField
          aria-label={t("Quantité {name}", { name: lot.name })}
          type="number"
          min={1}
          max={1000}
          value={lot.qty}
          onChange={(e) => onChange({ qty: Number(e.target.value) })}
        />
      </label>
      <div className="line-fixed-price">
        <span className="field-label">{t(LIBELLES.prix)}</span>
        <span>{money(lot.price)}</span>
      </div>
      <label>
        <span className="field-label">{t(LIBELLES.remise)}</span>
        <DecimalField
          aria-label={t("Remise {name}", { name: lot.name })}
          value={lot.discount}
          onValue={(next) => onChange({ discount: next })}
        />
      </label>
      <div className="line-amount">
        <span>{t(LIBELLES.total)}</span>
        <strong>{money(lineTotal(lot))}</strong>
      </div>
      <RowMenu disabled={disabled} label={t("Autres actions pour {name}", { name: lot.name })} hint={t("Autres actions")}>
        {actions}
        <DropdownMenuItem variant="destructive" onSelect={onRemove}>
          {t(LIBELLES.supprimer)}
        </DropdownMenuItem>
      </RowMenu>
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
              <span className="muted">{manualCaption(p, lang) || p.sku || t("Produit hors catalogue")}</span>
            </div>
            <label>
              <span className="field-label">{t("Qté par lot")}</span>
              <NumberField
                aria-label={t("Quantité {name} dans le lot", { name: p.name })}
                type="number"
                min={1}
                max={100}
                value={p.qty}
                onChange={(e) => onPartQty(p.id, Number(e.target.value))}
              />
            </label>
            <span className="lot-part-price">{money(p.price)}</span>
            <TooltipButton
              className="icon-button"
              aria-label={t("Retirer {name} du lot", { name: p.name })}
              hint={t("Retirer du lot")}
              onClick={() => onRemovePart(p.id)}
            >
              ×
            </TooltipButton>
          </div>
        ))}
        <Toggle className="add-action lot-add" pressed={adding} onPressedChange={onAddPart}>
          {t("Ajouter un produit au lot")}
        </Toggle>
      </div>
      {error && (
        <p className="product-row-error" role="alert">
          {t(error)}
        </p>
      )}
    </div>
  );
}
