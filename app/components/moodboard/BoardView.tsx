import type { CSSProperties, ReactNode } from "react";
import {
  BOARD_RATIO,
  TEXT_STYLES,
  cropBox,
  frameRatio,
  isDark,
  materialCaption,
  sourceRatio,
  visibleCrop,
  type Board,
  type BoardItem,
  type MaterialItem,
  type PhotoItem,
} from "../../domain/moodboard";
import { jeton } from "../../design/jetons";
import { widths } from "../catalog/image";

export function BoardView({
  board,
  resolve,
  renderItem,
  className,
  style,
  children,
  font = "Inter, -apple-system, 'Segoe UI', Arial, sans-serif",
  decorative = false,
}: {
  board: Board;
  resolve: (src: string, item: BoardItem) => string;
  renderItem?: (item: BoardItem, content: ReactNode, style: CSSProperties) => ReactNode;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
  font?: string;
  /** Vignette dans un bouton déjà nommé (« Page 2 ») : ses textes sont
   * cachés aux lecteurs d'écran, le nom du bouton reste son texte visible. */
  decorative?: boolean;
}) {
  return (
    <div
      className={className}
      data-apercu=""
      aria-hidden={decorative || undefined}
      style={{
        position: "relative",
        width: "100%",
        aspectRatio: String(BOARD_RATIO),
        background: board.background,
        overflow: "hidden",
        containerType: "inline-size",
        fontFamily: font,
        ...style,
      }}
    >
      {board.itemsBackToFront.map((item) => {
        const box: CSSProperties = {
          position: "absolute",
          left: `${item.x * 100}%`,
          top: `${item.y * 100}%`,
          width: `${item.w * 100}%`,
          height: `${item.h * 100}%`,
        };
        const content = (
          <ItemContent
            item={item}
            resolve={resolve}
            dark={isDark(board.background)}
            editor={!!renderItem}
            thumbnail={decorative}
          />
        );
        return renderItem ? (
          renderItem(item, content, box)
        ) : (
          <div key={item.id} style={box}>
            {content}
          </div>
        );
      })}
      {children}
    </div>
  );
}

function ItemContent({
  item,
  resolve,
  dark,
  editor,
  thumbnail,
}: {
  item: BoardItem;
  resolve: (src: string, item: BoardItem) => string;
  dark: boolean;
  editor: boolean;
  thumbnail: boolean;
}) {
  if (item.kind === "material") {
    const caption = materialCaption(item);
    return (
      <>
        {item.crop ? (
          <CroppedImage item={item} src={resolve(item.src, item)} alt={item.name} />
        ) : (
          <img
            src={resolve(item.src, item)}
            alt={item.name}
            draggable={false}
            style={{
              display: "block",
              width: "100%",
              height: "100%",
              objectFit: "cover",
              userSelect: "none",
              pointerEvents: "none",
              boxShadow: `inset 0 0 0 ${jeton("--trait-1")} ${jeton("--couleur-16181a-a8")}`,
            }}
          />
        )}
        {(item.name || caption) && (
          <div
            style={{
              position: "absolute",
              top: "100%",
              left: 0,
              width: "max(100%, 14cqw)",
              paddingTop: "0.4cqw",
              fontSize: `${TEXT_STYLES.small.sizePctOfBoardWidth}cqw`,
              lineHeight: jeton("--interligne-1-3"),
              color: dark ? jeton("--couleur-d6d3cc") : jeton("--couleur-5f5d58"),
            }}
          >
            {item.name && (
              <div style={{ color: dark ? jeton("--couleur-ffffff") : jeton("--couleur-16181a"), overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {item.name}
              </div>
            )}
            {caption && (
              <div style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{caption}</div>
            )}
          </div>
        )}
      </>
    );
  }
  if (item.kind === "photo" && item.crop)
    return <CroppedImage item={item} src={resolve(item.src, item)} alt={item.alt} />;
  if (item.kind === "photo") {
    // Les vignettes partagent leur URL avec la palette. Le diaporama, le PDF
    // et les recadrages gardent l'image entière, quelle que soit la largeur.
    const srcSet = editor ? widths(item.src, [300, 600, 900, 1200]) : undefined;
    return (
      <img
        src={resolve(item.src, item)}
        srcSet={srcSet}
        sizes={srcSet ? `${Math.ceil(item.w * 100)}vw` : undefined}
        loading={thumbnail ? "lazy" : undefined}
        alt={item.alt}
        draggable={false}
        style={{
          display: "block",
          width: "100%",
          height: "100%",
          objectFit: "contain",
          userSelect: "none",
          pointerEvents: "none",
        }}
      />
    );
  }
  if (item.kind === "color")
    return (
      <>
        <div
          style={{
            width: "100%",
            height: "100%",
            background: item.color,
            boxShadow: `inset 0 0 0 ${jeton("--trait-1")} ${jeton("--couleur-16181a-a8")}`,
          }}
        />
        {item.label && (
          <div
            style={{
              position: "absolute",
              top: "100%",
              left: 0,
              right: 0,
              paddingTop: "0.4cqw",
              fontSize: `${TEXT_STYLES.small.sizePctOfBoardWidth}cqw`,
              lineHeight: jeton("--interligne-1-25"),
              color: dark ? jeton("--couleur-d6d3cc") : jeton("--couleur-5f5d58"),
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {item.label}
          </div>
        )}
      </>
    );
  const t = TEXT_STYLES[item.style];
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        fontSize: `${t.sizePctOfBoardWidth}cqw`,
        fontWeight: t.weight,
        lineHeight: jeton("--interligne-1-25"),
        letterSpacing: item.style === "title" ? jeton("--approche-moins-0-01em") : undefined,
        color: item.color,
        textAlign: item.align,
        whiteSpace: "pre-wrap",
        overflowWrap: "break-word",
      }}
    >
      {item.text}
    </div>
  );
}

function CroppedImage({ item, src, alt }: { item: PhotoItem | MaterialItem; src: string; alt: string }) {
  const c = visibleCrop(item.crop, frameRatio(item), sourceRatio(item));
  const b = cropBox(c);
  return (
    <div style={{ position: "relative", width: "100%", height: "100%", overflow: "hidden" }}>
      <img
        src={src}
        alt={alt}
        draggable={false}
        style={{
          position: "absolute",
          left: `${b.left}%`,
          top: `${b.top}%`,
          width: `${b.width}%`,
          height: `${b.height}%`,
          maxWidth: "none",
          userSelect: "none",
          pointerEvents: "none",
        }}
      />
      {item.kind === "material" && (
        <div style={{ position: "absolute", inset: 0, boxShadow: `inset 0 0 0 ${jeton("--trait-1")} ${jeton("--couleur-16181a-a8")}` }} />
      )}
    </div>
  );
}
