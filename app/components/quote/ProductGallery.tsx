import { ImageIcon, Pencil } from "lucide-react";
import type { ReactNode } from "react";
import { catalogueTitle } from "../../domain/dimensions";
import { documentImage } from "../../domain/document-image";
import { chosen, lineTotal, optionsOf, type QuoteState } from "../../domain/quote";
import { useT } from "../../i18n/react";
import { sized } from "../catalog/image";

export function ProductGallery({ groups, state, onEdit, assignment, overview = false }: {
  groups: QuoteState["groups"];
  state: QuoteState;
  onEdit: (id: string) => void;
  assignment?: (groupId: string) => ReactNode;
  overview?: boolean;
}) {
  const { t, money } = useT();
  const counts = new Map<string, number>();
  const products = groups.map((group) => {
    const line = chosen(group);
    const [title, ...finish] = line.name.split(" - ");
    const { name, size } = catalogueTitle(title);
    counts.set(name, (counts.get(name) ?? 0) + 1);
    return { group, line, name, size, finish };
  });
  return (
    <div className="project-product-grid">
      {products.map(({ group, line, name, size, finish }) => {
        const image = documentImage(line.image) || documentImage(line.parts?.[0]?.image);
        const repeated = (counts.get(name) ?? 0) > 1;
        const caption = [overview && repeated && group.section, size, ...finish].filter(Boolean).join(" · ");
        const choices = group.items.length - 1 + optionsOf(state, group.id).length;
        return (
          <div className="gallery-entry" key={group.id}>
            <button type="button" className="gallery-product" title={overview ? [group.section, line.name].join(" · ") : line.name} onClick={() => onEdit(line.id)}>
              <span className="gallery-photo">
                {image ? <img src={sized(image, 640)} alt="" loading="lazy" /> : <ImageIcon aria-hidden="true" />}
                <span className="gallery-edit"><Pencil size={14} aria-hidden="true" /><span className="sr-only">{t("Modifier")}</span></span>
              </span>
              <strong>{name}</strong>
              {(!overview || repeated) && caption && <span>{caption}</span>}
              {choices > 0 && <span>{choices === 1 ? t("et {more} autre ligne", { more: choices }) : t("et {more} autres lignes", { more: choices })}</span>}
              <span className="gallery-amount">
                <span>{overview ? `×${line.qty}` : `${t("Qté")} ${line.qty}`}</span>
                <b>{!line.priceConfirmed ? t("À vérifier") : overview
                  ? money(lineTotal(line)) : t("{v1} HTVA", { v1: money(lineTotal(line)) })}</b>
              </span>
            </button>
            {assignment?.(group.id)}
          </div>
        );
      })}
    </div>
  );
}
