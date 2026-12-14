import { useEffect, useRef, useState, type RefObject } from "react";
import { useT } from "../../i18n/react";
import {
  CATALOGUE_BIG_STEP,
  CATALOGUE_MIN,
  CATALOGUE_STEP,
  QUOTE_MIN,
  catalogueWidthCookie,
  clampCatalogueWidth,
} from "../../domain/catalogue-width";

/**
 * Séparation entre le catalogue et le devis (Cyril, 14/12/2026) : on la
 * glisse à gauche ou à droite, ou on la déplace aux flèches du clavier.
 * Double-clic : retour à la largeur par défaut. Pendant le glissé, seule une
 * variable CSS change : la page ne se redessine pas à chaque mouvement.
 */
export function PaneDivider({
  workspace,
}: {
  workspace: RefObject<HTMLDivElement | null>;
}) {
  const { t } = useT();
  const [percent, setPercent] = useState<number | null>(null);
  const drag = useRef<{ x: number; width: number } | null>(null);

  const paneWidth = () =>
    workspace.current
      ?.querySelector<HTMLElement>(":scope > .catalogue-pane")
      ?.getBoundingClientRect().width ?? 0;
  const measure = () => {
    const ws = workspace.current;
    if (ws && ws.clientWidth) setPercent(Math.round((paneWidth() / ws.clientWidth) * 100));
  };
  const apply = (px: number) => {
    const ws = workspace.current;
    if (!ws) return 0;
    const w = clampCatalogueWidth(px, ws.clientWidth);
    ws.style.setProperty("--catalogue-w", `${w}px`);
    return w;
  };
  const keep = (px: number | null) => {
    document.cookie = catalogueWidthCookie(px);
    measure();
  };

  useEffect(() => {
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  return (
    <div
      className="pane-divider"
      role="separator"
      aria-orientation="vertical"
      aria-label={t("Largeur du catalogue")}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent ?? undefined}
      aria-valuetext={
        percent === null ? undefined : t("Catalogue : {n} % de la largeur", { n: percent })
      }
      tabIndex={0}
      title={t("Glisser pour élargir le catalogue ou le devis. Double-clic : largeur par défaut.")}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, width: paneWidth() };
        workspace.current?.classList.add("is-resizing");
      }}
      onPointerMove={(e) => {
        if (!drag.current) return;
        apply(drag.current.width + e.clientX - drag.current.x);
      }}
      onPointerUp={(e) => {
        if (!drag.current) return;
        const w = apply(drag.current.width + e.clientX - drag.current.x);
        drag.current = null;
        workspace.current?.classList.remove("is-resizing");
        keep(w);
      }}
      onPointerCancel={() => {
        drag.current = null;
        workspace.current?.classList.remove("is-resizing");
      }}
      onDoubleClick={() => {
        workspace.current?.style.removeProperty("--catalogue-w");
        keep(null);
      }}
      onKeyDown={(e) => {
        const ws = workspace.current;
        if (!ws) return;
        const step = e.shiftKey ? CATALOGUE_BIG_STEP : CATALOGUE_STEP;
        const now = paneWidth();
        const next =
          e.key === "ArrowLeft"
            ? now - step
            : e.key === "ArrowRight"
              ? now + step
              : e.key === "Home"
                ? CATALOGUE_MIN
                : e.key === "End"
                  ? ws.clientWidth - QUOTE_MIN
                  : null;
        if (next === null) return;
        e.preventDefault();
        keep(apply(next));
      }}
    />
  );
}
