import { memo, useMemo, type CSSProperties, type ReactNode, type Ref } from "react";
import { PAGE_H, PAGE_W, type InkItem, type PageContent, type PhotoItem, type TextItem } from "../../domain/carnet";
import { inkPath } from "./ink";

export const pct = (v: number, of: number) => `${(v / of) * 100}%`;

export function textStyle(t: Pick<TextItem, "x" | "y" | "w" | "size" | "color">): CSSProperties {
  return {
    left: pct(t.x, PAGE_W),
    top: pct(t.y, PAGE_H),
    width: pct(t.w, PAGE_W),
    fontSize: `${t.size / 10}cqw`,
    color: t.color,
  };
}

const Ink = memo(function Ink({ item }: { item: InkItem }) {
  return (
    <path
      d={inkPath(item)}
      fill={item.color}
      className={item.tool === "marker" ? "cn-marker" : undefined}
    />
  );
});

export function PageArt({
  content,
  fileUrl,
  hidden,
  editing,
  children,
  inkRef,
  className = "",
  sheetRef,
  thumb,
}: {
  content: PageContent;
  fileUrl: (file: string) => string;
  hidden?: Set<string>;
  editing?: string | null;
  children?: ReactNode;
  inkRef?: Ref<SVGGElement>;
  className?: string;
  sheetRef?: Ref<HTMLDivElement>;
  thumb?: boolean;
}) {
  const photos = content.items.filter((i): i is PhotoItem => i.t === "photo");
  const texts = content.items.filter((i): i is TextItem => i.t === "text");
  // Le zoom et l'état de la sauvegarde ne modifient aucun des traits.
  const strokes = useMemo(
    () => content.items.map((i) => i.t === "ink" && !hidden?.has(i.id) ? <Ink key={i.id} item={i} /> : null),
    [content.items, hidden],
  );
  return (
    <div ref={sheetRef} className={`cn-sheet paper-${content.paper} ${className}`} data-apercu="">
      {photos.map((p) => (
        <img
          key={p.id}
          className="cn-photo"
          data-item={p.id}
          src={fileUrl(p.file)}
          alt=""
          draggable={false}
          loading={thumb ? "lazy" : undefined}
          style={{ left: pct(p.x, PAGE_W), top: pct(p.y, PAGE_H), width: pct(p.w, PAGE_W), height: pct(p.h, PAGE_H) }}
        />
      ))}
      {texts.map((t) =>
        t.id === editing ? null : (
          <div key={t.id} className="cn-text" data-item={t.id} style={textStyle(t)}>
            {t.text}
          </div>
        ),
      )}
      <svg className="cn-ink" viewBox={`0 0 ${PAGE_W} ${PAGE_H}`} aria-hidden="true">
        {strokes}
        <g ref={inkRef} />
      </svg>
      {children}
    </div>
  );
}
