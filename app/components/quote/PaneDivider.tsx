import { useEffect, useRef, useState, type RefObject } from "react";
import { useT } from "../../i18n/react";
import {
  CATALOGUE_BIG_STEP,
  catalogueBounds,
  rubberBand,
  CATALOGUE_MIN,
  CATALOGUE_STEP,
  QUOTE_MIN,
  catalogueWidthCookie,
  clampCatalogueWidth,
} from "../../domain/catalogue-width";

/**
 * Séparation entre le catalogue et le devis (Cyril, 14/12/2026) : on la
 * glisse à gauche ou à droite, ou on la déplace aux flèches du clavier.
 * Double-clic : retour à la largeur par défaut.
 *
 * Pendant le glissé, seules la colonne de la grille et la position de la
 * poignée changent, une fois par image, en style direct sur ces deux
 * éléments. La variable --catalogue-w, héritée par tout le catalogue et tout
 * le devis, n'est écrite qu'au lâcher : l'écrire à chaque mouvement
 * recalculait les styles de toute la page (relevé de la PR 258, skill
 * gestures). Au-delà d'une borne, la séparation résiste, puis revient.
 */
export function PaneDivider({
  workspace,
}: {
  workspace: RefObject<HTMLDivElement | null>;
}) {
  const { t } = useT();
  const [percent, setPercent] = useState<number | null>(null);
  const drag = useRef<{ x: number; width: number; px: number; frame: number } | null>(null);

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
        const width = paneWidth();
        drag.current = { x: e.clientX, width, px: width, frame: 0 };
        workspace.current?.classList.remove("is-settling");
        workspace.current?.classList.add("is-resizing");
      }}
      onPointerMove={(e) => {
        const d = drag.current,
          ws = workspace.current;
        if (!d || !ws) return;
        const { min, max } = catalogueBounds(ws.clientWidth);
        d.px = rubberBand(d.width + e.clientX - d.x, min, max);
        const handle = e.currentTarget;
        // Un seul changement par image affichée, même à 240 événements/s.
        if (!d.frame)
          d.frame = requestAnimationFrame(() => {
            d.frame = 0;
            ws.style.gridTemplateColumns = `${d.px}px minmax(0, 1fr)`;
            handle.style.left = `${d.px}px`;
          });
      }}
      onPointerUp={(e) => {
        const d = drag.current;
        if (!d) return;
        cancelAnimationFrame(d.frame);
        drag.current = null;
        const ws = workspace.current;
        if (!ws) return;
        ws.classList.remove("is-resizing");
        // Retour à la borne s'il le faut, puis la largeur passe à la variable,
        // une seule fois.
        ws.classList.add("is-settling");
        const w = apply(d.px);
        ws.style.removeProperty("grid-template-columns");
        e.currentTarget.style.removeProperty("left");
        window.setTimeout(() => ws.classList.remove("is-settling"), 220);
        keep(w);
      }}
      onPointerCancel={(e) => {
        const d = drag.current;
        if (d) cancelAnimationFrame(d.frame);
        drag.current = null;
        const ws = workspace.current;
        ws?.classList.remove("is-resizing");
        ws?.style.removeProperty("grid-template-columns");
        e.currentTarget.style.removeProperty("left");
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
