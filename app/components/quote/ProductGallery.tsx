import { ArrowRightLeft, ImageIcon, Pencil } from "lucide-react";
import type { ReactNode } from "react";
import { catalogueTitle } from "../../domain/dimensions";
import { documentImage } from "../../domain/document-image";
import { measureLabel } from "../../domain/manual-display";
import { isManualLine, ManualIcon, PendingQuoteBadge } from "./ManualLineVisuals";
import { ManualVisual } from "./ManualVisual";
import { chosen, lineTotal, optionsOf, type Line, type QuoteState } from "../../domain/quote";
import { useT } from "../../i18n/react";
import { Quantity } from "../catalog/Quantity";
import { Button } from "../ui/button";
import { sized } from "../catalog/image";

export function ProductGallery({ groups, state, onEdit, onManual, onQty, onMove, assignment }: {
  groups: QuoteState["groups"];
  state: QuoteState;
  onEdit: (id: string) => void;
  onManual?: (line: Line) => void;
  assignment?: (groupId: string) => ReactNode;
  onQty: (id: string, qty: number) => void;
  onMove: (groupId: string) => void;
}) {
  const { t, money, lang } = useT();

  const products = groups.map((group) => {
    const line = chosen(group);
    const [title, ...finish] = line.name.split(" - ");
    const { name, size } = catalogueTitle(title);

    return { group, line, name, size, finish };
  });

  return (
    <div className="project-product-grid">
      {products.map(({ group, line, name, size, finish }) => {
        const image = documentImage(line.image) || documentImage(line.parts?.[0]?.image);
        const visual = line.manualPhoto || line.manualColor ? line : line.parts?.find((p) => p.manualPhoto || p.manualColor);
        const first = line.parts?.[0] ?? line;
        const edit = () => !line.parts && isManualLine(line) && onManual ? onManual(line) : onEdit(line.id);
        const caption = [size, ...finish, line.manualRef].filter(Boolean).join(" · ");
        const choices = group.items.length - 1 + optionsOf(state, group.id).length;

        return (
          <div className="gallery-entry" key={group.id}>
            <button type="button" className="gallery-product" title={line.name} onClick={edit}>
              <span className="gallery-photo">
                {image ? <img src={sized(image, 640)} alt="" loading="lazy" />
                  : visual ? <ManualVisual line={visual} />
                  : isManualLine(first) ? <ManualIcon line={first} /> : <ImageIcon aria-hidden="true" />}
                <span className="gallery-edit"><Pencil size={14} aria-hidden="true" />{t("Modifier")}</span>
              </span>
              <strong>{name}</strong>
              {caption && <span>{caption}</span>}
              {choices > 0 && <span>{choices === 1 ? t("et {more} autre ligne", { more: choices }) : t("et {more} autres lignes", { more: choices })}</span>}
            </button>
            <div className="gallery-amount">
              {line.pendingQuote ? (
                <PendingQuoteBadge name={line.name} onEdit={onManual && edit} />
              ) : (
                <>
                  {line.areaPricing && line.qty === 1
                    ? <span>{measureLabel(line.areaPricing, lang)}</span>
                    : <Quantity title={line.name} value={line.qty} onChange={(qty) => onQty(line.id, qty)} />}
                  <b>{!line.priceConfirmed ? t("À vérifier") : t("{v1} HTVA", { v1: money(lineTotal(line)) })}</b>
                </>
              )}
            </div>
            <Button className="gallery-move" type="button" variant="ghost" size="sm"
              aria-label={t("Déplacer {name}", { name: line.name })} onClick={() => onMove(group.id)}>
              <ArrowRightLeft size={14} aria-hidden="true" />{t("Déplacer")}
            </Button>
            {assignment?.(group.id)}
          </div>
        );
      })}
    </div>
  );
}
