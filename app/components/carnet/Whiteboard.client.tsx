import { useEffect, useRef, useState } from "react";
import {
  Excalidraw,
  MainMenu,
  exportToCanvas,
  getDataURL,
  getNonDeletedElements,
  hashElementsVersion,
  restoreElements,
} from "@excalidraw/excalidraw";
import type {
  BinaryFiles,
  ExcalidrawImperativeAPI,
  ExcalidrawInitialDataState,
} from "@excalidraw/excalidraw/types";
import type {
  ExcalidrawElement,
  FileId,
} from "@excalidraw/excalidraw/element/types";
import "@excalidraw/excalidraw/index.css";
import { photoIds, type Item, type PageContent } from "../../domain/carnet";
import { useT } from "../../i18n/react";
import { triplets } from "./ink";

type Scene = NonNullable<PageContent["scene"]>;
type Props = {
  content: PageContent;
  fileUrl: (id: string) => string;
  readOnly: boolean;
  onPhoto: (file: File) => Promise<string>;
  onSave: (content: PageContent, thumbnail: () => Promise<string>) => void;
  onSelection: (id: string | null) => void;
};

// Excalidraw restaure les propriétés manquantes de ces anciens objets.
// On ne remplace la page en base qu'après la première vraie modification.
function legacyItem(item: Item) {
  const { id } = item;
  if (item.t === "photo")
    return {
      id,
      type: "image",
      x: item.x,
      y: item.y,
      width: item.w,
      height: item.h,
      fileId: item.file,
      status: "saved",
    };
  if (item.t === "text")
    return {
      id,
      type: "text",
      x: item.x,
      y: item.y,
      width: item.w,
      height: item.size * 1.25,
      fontSize: item.size,
      fontFamily: 2,
      text: item.text,
      originalText: item.text,
      strokeColor: item.color,
      autoResize: false,
    };
  const [x, y] = item.pts;
  const samples = triplets(item.pts);
  return {
    id,
    type: "freedraw",
    x,
    y,
    strokeColor: item.color,
    strokeWidth: item.size / 4,
    opacity: item.tool === "marker" ? 40 : 100,
    points: samples.map(([a, b]) => [a - x, b - y]),
    pressures: item.pr ? samples.map((p) => p[2]) : [],
    simulatePressure: !item.pr,
  };
}

async function openPage(
  content: PageContent,
  fileUrl: Props["fileUrl"],
): Promise<ExcalidrawInitialDataState> {
  const files: BinaryFiles = {};
  await Promise.all(
    [...new Set(photoIds(content))].map(async (key) => {
      const response = await fetch(fileUrl(key), {
        credentials: "same-origin",
      });
      if (!response.ok) throw Error("Photo illisible.");
      const blob = await response.blob();
      const mimeType = blob.type;
      if (
        mimeType !== "image/jpeg" &&
        mimeType !== "image/png" &&
        mimeType !== "image/webp"
      )
        throw Error("Photo illisible.");
      // SAFETY: identifiant de fichier du carnet vérifié par son API privée.
      files[key] = {
        id: key as FileId,
        mimeType,
        dataURL: await getDataURL(blob),
        created: Date.now(),
      };
    }),
  );
  const items: readonly object[] =
    content.scene?.elements ?? content.items.map(legacyItem);
  // SAFETY: restoreElements est l'importeur natif des objets JSON partiels.
  const elements = restoreElements(
    items as readonly ExcalidrawElement[],
    null,
    { repairBindings: true, refreshDimensions: !content.scene },
  );
  if (elements.length !== items.length)
    throw Error("Page illisible : rechargez le carnet.");
  return {
    elements,
    files,
    scrollToContent: true,
    appState: {
      ...(content.scene && {
        viewBackgroundColor: content.scene.viewBackgroundColor,
      }),
      gridModeEnabled:
        content.scene?.gridModeEnabled ?? content.paper === "grid",
    },
  };
}

export default function Whiteboard({
  content,
  fileUrl,
  onPhoto,
  onSave,
  onSelection,
  readOnly,
}: Props) {
  const { t, lang } = useT();
  const [initial] = useState(content);
  const [data, setData] = useState<ExcalidrawInitialDataState>();
  const [failed, setFailed] = useState(false);
  const last = useRef<string>();
  const api = useRef<ExcalidrawImperativeAPI>();
  const viewport = useRef<string>();
  useEffect(() => {
    let disposed = false;
    openPage(initial, fileUrl).then(
      (value) => {
        if (!disposed) setData(value);
      },
      () => {
        if (!disposed) setFailed(true);
      },
    );
    return () => {
      disposed = true;
    };
  }, [initial, fileUrl]);
  if (failed)
    return <p role="alert">{t("Page illisible : rechargez le carnet.")}</p>;
  if (!data) return <p role="status">{t("Chargement…")}</p>;

  return (
    <Excalidraw
      initialData={data}
      excalidrawAPI={(instance) => {
        api.current = instance;
      }}
      langCode={lang === "en" ? "en" : lang === "nl" ? "nl-NL" : "fr-FR"}
      viewModeEnabled={readOnly}
      validateEmbeddable={false}
      handleKeyboardGlobally={false}
      generateIdForFile={onPhoto}
      UIOptions={{
        canvasActions: { loadScene: false, saveToActiveFile: false },
      }}
      onChange={(all, state, files) => {
        if (
          state.isLoading ||
          state.newElement ||
          state.resizingElement ||
          state.editingTextElement
        )
          return;
        const elements = getNonDeletedElements(all);
        // Une planche préparée sur grand écran doit aussi tenir au téléphone.
        const size = state.width + "x" + state.height;
        if (viewport.current !== size && state.width && state.height) {
          viewport.current = size;
          if (elements.length)
            requestAnimationFrame(() => {
              api.current?.scrollToContent(elements, {
                fitToContent: true,
                viewportZoomFactor: 0.8,
              });
            });
        }
        const selected = elements.find((e) => state.selectedElementIds[e.id]);
        onSelection(selected?.type === "image" ? selected.fileId : null);
        const { viewBackgroundColor, gridModeEnabled } = state;
        const version = [
          hashElementsVersion(elements),
          viewBackgroundColor,
          gridModeEnabled,
        ].join("/");
        const previous = last.current;
        last.current = version;
        if (readOnly || !previous || previous === version) return;
        const scene: Scene = {
          // SAFETY: objets natifs générés par l'éditeur, validés de nouveau à l'enregistrement.
          elements: JSON.parse(JSON.stringify(elements)),
          viewBackgroundColor,
          gridModeEnabled,
        };
        onSave({ v: 1, items: [], paper: initial.paper, scene }, async () => {
          if (!elements.length) return "";
          const canvas = await exportToCanvas({
            elements,
            files,
            appState: { viewBackgroundColor, exportBackground: true },
            maxWidthOrHeight: 360,
          });
          return canvas.toDataURL("image/webp", 0.75);
        });
      }}
    >
      <MainMenu>
        <MainMenu.DefaultItems.Export />
        <MainMenu.DefaultItems.SaveAsImage />
        <MainMenu.DefaultItems.SearchMenu />
        <MainMenu.DefaultItems.Help />
        <MainMenu.DefaultItems.ChangeCanvasBackground />
        <MainMenu.DefaultItems.ClearCanvas />
      </MainMenu>
    </Excalidraw>
  );
}
