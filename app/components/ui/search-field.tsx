/**
 * Champ de recherche d'une liste (relecture du 14/12/2026, défaut 85) : le
 * même dessin que le bouton « Rechercher » de la barre latérale (loupe dans
 * le champ, filet fin, fond de page), une largeur maximale de 24rem.
 * Placeholder : ce qu'on cherche, « Rechercher un devis, un client… ». Quand
 * il ne tient pas dans le champ (téléphone), il devient « Rechercher… » au
 * lieu d'être coupé au milieu d'un mot (relecture 3, défaut 26).
 */
import * as React from "react";
import { Search } from "lucide-react";
import { Input } from "./input";
import { cn } from "~/lib/utils";
import { useT } from "~/i18n/react";

type Props = Omit<React.ComponentPropsWithoutRef<"input">, "type"> & {
  /** Classe du conteneur (largeur, marge). */
  wrapperClassName?: string;
  /** Placeholder court quand le long ne tient pas ; « Rechercher… » par défaut. */
  shortPlaceholder?: string;
};

let canvas: HTMLCanvasElement | null = null;
/** Largeur du texte dans la police du champ. */
function textWidth(el: HTMLInputElement, text: string) {
  canvas ??= document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) return 0;
  const cs = getComputedStyle(el);
  ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  return ctx.measureText(text).width;
}

/** Le placeholder long tant qu'il tient dans le champ, sinon le court. */
function useFittingPlaceholder(ref: React.RefObject<HTMLInputElement | null>, long?: string, short?: string) {
  const [fits, setFits] = React.useState(true);
  React.useEffect(() => {
    const el = ref.current;
    if (!el || !long || !short || typeof ResizeObserver === "undefined") return;
    const check = () => {
      const cs = getComputedStyle(el);
      const room = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      setFits(textWidth(el, long) <= room);
    };
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref, long, short]);
  return fits ? long : short;
}

export const SearchField = React.forwardRef<HTMLInputElement, Props>(function SearchField(
  { className, wrapperClassName, placeholder, shortPlaceholder, ...props },
  ref,
) {
  const { t } = useT();
  const inner = React.useRef<HTMLInputElement | null>(null);
  React.useImperativeHandle(ref, () => inner.current as HTMLInputElement);
  const shown = useFittingPlaceholder(inner, placeholder, shortPlaceholder ?? t("Rechercher…"));
  return (
    <div data-slot="search-field" className={cn("relative w-full max-w-sm", wrapperClassName)}>
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        ref={inner}
        type="search"
        placeholder={shown}
        // Le nom du champ garde la phrase entière quand le placeholder est raccourci.
        aria-label={props["aria-label"] ?? (shown !== placeholder ? placeholder : undefined)}
        className={cn("bg-background pl-8", className)}
        {...props}
      />
    </div>
  );
});
