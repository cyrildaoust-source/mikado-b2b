import { memo, type CSSProperties, type ReactNode, type Ref } from "react";
import type { InkItem, PageContent, PhotoItem, TextItem } from "../../domain/carnet";
import { PAGE_H, PAGE_W } from "../../domain/carnet-card";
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
  const inks = content.items.filter((i): i is InkItem => i.t === "ink");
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
        {inks.map((i) => (hidden?.has(i.id) ? null : <Ink key={i.id} item={i} />))}
        <g ref={inkRef} />
      </svg>
      {children}
    </div>
  );
}
