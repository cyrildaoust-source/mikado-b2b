import { useEffect, useRef, useState, type ReactNode } from "react";
import { GripVerticalIcon } from "lucide-react";
import { jeton } from "../../design/jetons";
import {
  CATALOGUE_MIN,
  QUOTE_MIN,
  catalogueKeyDelta,
  catalogueWidthCookie,
  defaultCatalogueWidth,
} from "../../domain/catalogue-width";
import { useT } from "../../i18n/react";

type Drag = { id: number; x: number; start: number; previous: number | null };

// Deux volets de largeur contrainte. Le catalogue garde sa largeur en pixels
// après un glissé, et la retrouve si la tablette repasse en paysage.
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
  const group = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag>();
  const [preferred, setPreferred] = useState(initialWidth);
  const [available, setAvailable] = useState(0);

  useEffect(() => {
    const box = group.current;

    if (!box) return;

    // En mode tiroir le groupe est en display: contents et ne prend aucune place.
    const measure = () => setAvailable(Math.max(0, box.clientWidth - parseFloat(jeton("--trait-1"))));
    const observer = new ResizeObserver(measure);

    measure();
    observer.observe(box);

    return () => observer.disconnect();
  }, []);

  const max = available - QUOTE_MIN;
  const desktop = max >= CATALOGUE_MIN;
  const clamp = (value: number) => Math.min(max, Math.max(CATALOGUE_MIN, value));
  const size = desktop ? clamp(preferred ?? defaultCatalogueWidth(window.innerWidth)) : initialWidth;
  const percent = (value: number) => Math.round(value * 100000 / available) / 1000;

  const save = (px: number | null) => {
    const width = px === null ? null : Math.round(clamp(px));

    setPreferred(width);
    document.cookie = catalogueWidthCookie(width);
  };

  return (
    <div
      className={`quote-workspace${open ? " catalogue-open" : ""}`}
      data-initial={!desktop ? (initialWidth === null ? "default" : "saved") : undefined}
    >
      <div ref={group} data-group data-slot="resizable-panel-group" className="flex h-full w-full overflow-hidden">
        <div
          id="catalogue"
          data-panel
          data-slot="resizable-panel"
          className="min-w-0 shrink-0"
          style={{ flexBasis: size ?? jeton("--taille-33vw") }}
        >
          {catalogue}
        </div>
        <div
          data-slot="resizable-handle"
          data-separator={desktop ? "inactive" : "disabled"}
          role="separator"
          aria-label={t("Largeur du catalogue")}
          aria-controls="catalogue"
          aria-orientation="vertical"
          aria-disabled={!desktop || undefined}
          tabIndex={desktop ? 0 : undefined}
          aria-valuemin={desktop ? percent(CATALOGUE_MIN) : undefined}
          aria-valuemax={desktop ? percent(max) : undefined}
          aria-valuenow={desktop && size !== null ? percent(size) : undefined}
          aria-valuetext={desktop && size !== null ? t("Catalogue : {n} % de la largeur", { n: Math.round(percent(size)) }) : undefined}
          title={t("Glisser pour élargir le catalogue ou le devis. Double-clic : largeur par défaut.")}
          className="relative flex w-px shrink-0 touch-none items-center justify-center bg-border select-none after:absolute after:inset-y-0 after:left-1/2 after:z-10 after:w-2.5 after:-translate-x-1/2 pointer-coarse:after:w-5 focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-hidden"
          style={{ cursor: desktop ? "col-resize" : undefined }}
          onDoubleClick={() => save(null)}
          onKeyDown={(e) => {
            if (!desktop || size === null) return;
            const delta = catalogueKeyDelta(e.key, e.shiftKey);

            if (!delta && e.key !== "Home" && e.key !== "End") return;
            e.preventDefault();
            save(e.key === "Home" ? CATALOGUE_MIN : e.key === "End" ? max : size + delta);
          }}
          onPointerDown={(e) => {
            if (!desktop || size === null || !e.isPrimary || e.button !== 0) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { id: e.pointerId, x: e.clientX, start: size, previous: preferred };
          }}
          onPointerMove={(e) => {
            const d = drag.current;

            if (desktop && d?.id === e.pointerId)
              setPreferred(clamp(d.start + e.clientX - d.x));
          }}
          onPointerUp={(e) => {
            const d = drag.current;

            if (!d || d.id !== e.pointerId) return;
            drag.current = undefined;

            if (desktop && e.clientX !== d.x) save(d.start + e.clientX - d.x);
            else setPreferred(d.previous);
          }}
          onLostPointerCapture={(e) => {
            const d = drag.current;

            if (!d || d.id !== e.pointerId) return;
            drag.current = undefined;
            setPreferred(d.previous);
          }}
        >
          <div className="z-10 flex h-4 w-3 items-center justify-center rounded-xs border bg-border">
            <GripVerticalIcon className="size-2.5" />
          </div>
        </div>
        <div id="devis" data-panel data-slot="resizable-panel" className="flex min-w-0 flex-1">
          <div className="quote-pane min-w-0 flex-1">{children}</div>
        </div>
      </div>
    </div>
  );
}
