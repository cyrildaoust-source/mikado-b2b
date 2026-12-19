import type { ReactNode } from "react";
import { translateLead } from "../../i18n/core";
import { LineSurface, ManualUnitPrices } from "./ManualPrices";
import { isManualLine, ManualIcon, PendingQuoteBadge } from "./ManualLineVisuals";
import { ManualVisual } from "./ManualVisual";
import { manualCaption } from "../../domain/manual-display";
import { DecimalField, NumberField } from "./NumberField";
import { lineTotal, type Line } from "../../domain/quote";
import { documentImage } from "../../domain/document-image";
import { sized } from "../catalog/image";
import { isCataloguePrice } from "../../domain/pro";
import { useT } from "../../i18n/react";
import { LIBELLES } from "../../i18n/libelles";
import { DropdownMenuItem } from "../ui/DeferredMenu";
import { RowMenu } from "../ui/RowMenu";
import { Disclosure } from "../Disclosure";
import { Checkbox } from "~/components/ui/checkbox";
import { VariantRadioItem } from "../ui/variant-radio-group";
import { Textarea } from "~/components/ui/textarea";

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
  hasAlternatives,
  onChange,
  onRemove,
  option,
  priceLocked = false,
  onInfo,
  onEdit,
  lead = null,
  actions,
  disabled,
  error,
}: {
  /** Gestes propres à la ligne, posés en tête du menu ⋯. */
  actions?: ReactNode;
  disabled?: boolean;
  /** Erreur de validation de la ligne, dite sous la ligne (constat 14). */
  error?: string;
  /** Délai de la marque posé sur la fiche (« Délai marque : 4-5 semaines »). */
  lead?: string | null;
  onInfo?: () => void;
  onEdit?: () => void;
  priceLocked?: boolean;
  option?: { of: string; onToggle: (included: boolean) => void };
  line: Line;
  base?: Line;
  selected: boolean;
  hasAlternatives?: boolean;
  onChange: (patch: Partial<Line>) => void;
  onRemove: () => void;
}) {
  const { t, lang, money, signedMoney } = useT();
  const fromCatalogue = !isManualLine(i);
  const pending = !fromCatalogue && i.pendingQuote;
  const caption = [!fromCatalogue && i.vendor, manualCaption(i, lang) || i.sku].filter(Boolean).join(" · ");
  const info = fromCatalogue ? onInfo : undefined;
  const edit = fromCatalogue || disabled ? undefined : onEdit;
  const editLabel = option ? t("Modifier l’option") : t("Modifier le produit hors catalogue");
  const image = documentImage(i.image);

  const thumbnail = i.manualPhoto || i.manualColor ? (
    <ManualVisual line={i} className="product-thumb" />
  ) : image ? (
    <img className="product-thumb" src={sized(image, 160)} alt="" />
  ) : !fromCatalogue ? (
    <ManualIcon line={i} />
  ) : (
    <span className="product-placeholder" aria-hidden="true">
      ◇
    </span>
  );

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
          <Checkbox
            aria-label={t("Inclure l’option {name} dans le total", { name: i.name })}
            checked={selected}
            onCheckedChange={(checked) => option.onToggle(checked === true)}
          />
        )}
        {hasAlternatives && (
          <VariantRadioItem
            value={i.id}
            aria-label={t("Retenir {name}", { name: i.name })}
          />
        )}
        {info || edit ? (
          <button
            type="button"
            className="product-thumb-button"
            onClick={info ?? edit}
            aria-label={info ? t("Voir la fiche de {name}", { name: i.name }) : `${editLabel} · ${i.name}`}
            title={edit && editLabel}
            tabIndex={-1}
          >
            {thumbnail}
          </button>
        ) : thumbnail}
        <div className="product-name">
          {info || edit ? (
            <button
              type="button"
              className="product-name-button"
              onClick={info ?? edit}
              title={info ? t("Voir la fiche du produit") : editLabel}
              tabIndex={info ? -1 : undefined}
            >
              {i.name}
            </button>
          ) : (
            <strong>{i.name}</strong>
          )}
          {!fromCatalogue && (
            <div className="product-details">
              <Disclosure title={i.detail.trim() ? (
                <>
                  <span className="line-clamp-3 whitespace-pre-line group-data-[state=open]/disclosure:hidden">{i.detail}</span>
                  <span className="hidden group-data-[state=open]/disclosure:inline">{t("Description")}</span>
                </>
              ) : t("Description")}>
                <Textarea
                  aria-label={t("Description {name}", { name: i.name })}
                  value={i.detail}
                  readOnly={disabled}
                  maxLength={4000}
                  onChange={(e) => onChange({ detail: e.target.value })}
                />
              </Disclosure>
            </div>
          )}
          {(caption || fromCatalogue) && (
            <span className="muted" data-reference={i.manualRef || i.sku ? "" : undefined}>
              {caption || (i.variantId ? t("Produit Shopify") : t("Produit hors catalogue"))}
            </span>
          )}
          {lead && <span className="line-lead">{translateLead(lang, lead)}</span>}
          {base && !base.pendingQuote && !pending && (
            <span className="alternative-caption">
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
          {hasAlternatives && (
            <small className={selected ? "selection-label" : "muted"}>
              {selected ? t("Retenu dans le devis") : t("Variante non retenue")}
            </small>
          )}
        </div>
      </div>
      {pending ? (
        <PendingQuoteBadge name={i.name} onEdit={edit} />
      ) : (
        <>
          {!fromCatalogue && i.areaPricing && i.qty === 1 ? (
            <LineSurface area={i.areaPricing} name={i.name} onEdit={edit} product />
          ) : (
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
          )}
          {!fromCatalogue ? (
            <ManualUnitPrices line={i} onChange={onChange} product />
          ) : priceLocked && isCataloguePrice(i) ? (
            <div className="line-fixed-price">
              <span className="field-label">{t(LIBELLES.prix)}</span>
              <span>{money(i.price)}</span>
            </div>
          ) : (
            <label>
              <span className="field-label">{t(LIBELLES.prix)}</span>
              <DecimalField
                price
                aria-label={t("Prix {name}", { name: i.name })}
                value={i.price / 100}
                onValue={(next) =>
                  onChange({
                    price: Math.round(next * 100),
                    priceConfirmed: true,
                  })
                }
              />
            </label>
          )}
          <label>
            <span className="field-label">{t(LIBELLES.remise)}</span>
            <DecimalField
              aria-label={t("Remise {name}", { name: i.name })}
              value={i.discount}
              onValue={(next) => onChange({ discount: next })}
            />
          </label>
          <div className="line-amount">
            <span>{t(LIBELLES.total)}</span>
            <strong>{money(lineTotal(i))}</strong>
          </div>
        </>
      )}
      <RowMenu disabled={disabled} label={t("Autres actions pour {name}", { name: i.name })} hint={t("Autres actions")}>
        {edit && <DropdownMenuItem onSelect={edit}>{editLabel}</DropdownMenuItem>}
        {actions}
        {info && (
          <DropdownMenuItem onSelect={info}>
            {t(LIBELLES.voirFiche)}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem variant="destructive" onSelect={onRemove}>
          {t(LIBELLES.supprimer)}
        </DropdownMenuItem>
      </RowMenu>
      {error && (
        <p className="product-row-error" role="alert">
          {t(error)}
        </p>
      )}
    </div>
  );
}
