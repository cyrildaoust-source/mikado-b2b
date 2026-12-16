import { useEffect, useRef, useState, type ReactNode } from "react";
import { usePanelRef } from "react-resizable-panels";
import { jeton } from "../../design/jetons";
import {
  CATALOGUE_MIN,
  QUOTE_MIN,
  catalogueKeyDelta,
  catalogueWidthCookie,
  defaultCatalogueWidth,
} from "../../domain/catalogue-width";
import { useT } from "../../i18n/react";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "../ui/resizable";

export function QuoteWorkspace({
  initialWidth,
  open,
  catalogue,
  children,
}: {
  initialWidth: number | null;
  open: boolean;
  catalogue: ReactNode;
  children: ReactNode;
}) {
  const { t } = useT();
  const panel = usePanelRef();
  const width = useRef(initialWidth);
  const [desktop, setDesktop] = useState<boolean>();
  const [percent, setPercent] = useState<number>();

  useEffect(() => {
    const wide = matchMedia(`(min-width: ${jeton("--rupture-1001")})`);

    const adapt = () => {
      setDesktop(wide.matches);

      if (wide.matches && width.current === null)
        panel.current?.resize(defaultCatalogueWidth(window.innerWidth));
    };

    adapt();
    window.addEventListener("resize", adapt);

    return () => window.removeEventListener("resize", adapt);
  }, [panel]);

  const save = () => {
    requestAnimationFrame(() => {
      const pixels = panel.current?.getSize().inPixels;

      if (!pixels) return;
      width.current = Math.round(pixels);
      document.cookie = catalogueWidthCookie(width.current);
    });
  };

  return (
    <div
      className={`quote-workspace${open ? " catalogue-open" : ""}`}
      data-initial={desktop === undefined ? (initialWidth === null ? "default" : "saved") : undefined}
    >
      <ResizablePanelGroup
        orientation="horizontal"
        disabled={desktop === false}
        onLayoutChange={({ catalogue }) => setPercent(Math.round(catalogue))}
        onLayoutChanged={(_, { isUserInteraction }) => {
          if (isUserInteraction) save();
        }}
      >
        <ResizablePanel
          id="catalogue"
          panelRef={panel}
          defaultSize={initialWidth ?? jeton("--taille-33vw")}
          minSize={CATALOGUE_MIN}
          groupResizeBehavior="preserve-pixel-size"
          style={{ overflow: "visible" }}
        >
          {catalogue}
        </ResizablePanel>
        <ResizableHandle
          withHandle
          disabled={!desktop}
          aria-label={t("Largeur du catalogue")}
          aria-valuetext={percent === undefined ? undefined : t("Catalogue : {n} % de la largeur", { n: percent })}
          title={t("Glisser pour élargir le catalogue ou le devis. Double-clic : largeur par défaut.")}
          disableDoubleClick
          onDoubleClick={() => {
            width.current = null;
            panel.current?.resize(defaultCatalogueWidth(window.innerWidth));
            document.cookie = catalogueWidthCookie(null);
          }}
          onKeyDownCapture={(e) => {
            const delta = catalogueKeyDelta(e.key, e.shiftKey);

            if (!delta || !panel.current) return;
            e.preventDefault();
            panel.current.resize(panel.current.getSize().inPixels + delta);
            save();
          }}
        />
        <ResizablePanel
          id="devis"
          minSize={QUOTE_MIN}
          className="quote-pane"
          style={{ overflow: desktop === false ? "visible" : "auto" }}
        >
          {children}
        </ResizablePanel>
      </ResizablePanelGroup>
    </div>
  );
}
