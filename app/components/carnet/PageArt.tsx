import { memo, useMemo, type CSSProperties, type ReactNode, type Ref } from "react";
import type { InkItem, PageContent, PhotoItem, TextItem } from "../../domain/carnet";
import { PAGE_H, PAGE_W } from "../../domain/carnet-card";
import { inkPath } from "./ink";
import type { InkPreview } from "./InkPreview";

export const DENSE_INK = 400;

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

type Paths = Map<string, SVGPathElement>;

const Ink = memo(function Ink({ item, paths }: { item: InkItem; paths?: Paths }) {
  return (
    <path
      ref={paths && ((el) => {
        if (el) paths.set(item.id, el);
        else paths.delete(item.id);
      })}
      d={inkPath(item)}
      fill={item.color}
      className={item.tool === "marker" ? "cn-marker" : undefined}
    />
  );
});

export function PageArt({
  content,
  fileUrl,
  paths,
  preview: Preview,
  editing,
  children,
  inkRef,
  className = "",
  sheetRef,
  thumb,
}: {
  content: PageContent;
  fileUrl: (file: string) => string;
  paths?: Paths;
  preview?: typeof InkPreview;
  editing?: string | null;
  children?: ReactNode;
  inkRef?: Ref<SVGGElement>;
  className?: string;
  sheetRef?: Ref<HTMLDivElement>;
  thumb?: boolean;
}) {
  // À chaque zoom et changement d'état de la sauvegarde, garder les calques
  // déjà préparés, y compris les milliers de traits d'une page dense.
  const { photos, texts, strokes, mixed } = useMemo(() => {
    const photos: PhotoItem[] = [];
    const texts: TextItem[] = [];
    const strokes: ReactNode[] = [];
    let mixed = false;

    for (const item of content.items) {
      if (item.t === "photo") photos.push(item);
      else if (item.t === "text") texts.push(item);
      else if (item.t === "ink") {
        mixed ||= item.tool === "marker";
        strokes.push(<Ink key={item.id} item={item} paths={paths} />);
      }
    }

    return { photos, texts, strokes, mixed };
  }, [content.items, paths]);

  // Seul l'éditeur utilise le canvas. Les vignettes gardent le SVG.
  const preview = Preview && paths && strokes.length > DENSE_INK;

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
      {preview && <Preview key={mixed ? "mixed" : "pen"} items={content.items} paths={paths} mixed={mixed} />}
      <svg className="cn-ink" viewBox={`0 0 ${PAGE_W} ${PAGE_H}`} aria-hidden="true">
        {strokes}
        {!preview && <g ref={inkRef} />}
      </svg>
      {preview && (
        <svg className="cn-live" viewBox={`0 0 ${PAGE_W} ${PAGE_H}`} aria-hidden="true">
          <g ref={inkRef} />
        </svg>
      )}
      {children}
    </div>
  );
}
