import { useLayoutEffect, useRef, type TextareaHTMLAttributes } from "react";
import { Textarea } from "~/components/ui/textarea";

/**
 * Titre modifiable sur place (nom du projet, nom d'une pièce) : il passe à la
 * ligne au lieu de finir en « … ». Un champ d'une ligne coupait les noms longs
 * (« Rénovation complète de la maison de maître… », Cyril, 10/12/2026). La
 * touche Entrée valide sans créer de retour à la ligne ; un retour collé
 * devient une espace.
 */
export function TitreChamp({
  value,
  onChange,
  className,
  ...rest
}: Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "onChange" | "value"> & {
  value: string;
  onChange: (value: string) => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const e = ref.current;
    if (!e) return;
    const fit = () => {
      e.style.height = "auto";
      const cs = getComputedStyle(e);
      const borders = parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth);
      e.style.height = `${e.scrollHeight + borders}px`;
    };
    fit();
    // La largeur change avec l'écran, le volet replié ou une police chargée tard.
    let width = e.clientWidth;
    const ro = new ResizeObserver(() => {
      if (e.clientWidth === width) return;
      width = e.clientWidth;
      fit();
    });
    ro.observe(e);
    void document.fonts?.ready.then(fit);
    return () => ro.disconnect();
  }, [value]);
  return (
    <Textarea
      ref={ref}
      rows={1}
      // Titre écrit en place : sans cadre au repos, le cadre au survol et au
      // focus ; police et taille du titre parent (h1, en-tête de pièce). Le
      // dessin du champ shadcn imposait un cadre, 64 px de haut et 14 px.
      className={[
        "titre-champ min-h-0 -ml-1.5 w-[calc(100%+var(--spacing)*1.5)] px-1.5 border-transparent bg-transparent shadow-none hover:border-input focus-visible:border-ring",
        "text-[length:inherit] md:text-[length:inherit] [font-weight:inherit] [letter-spacing:inherit] [line-height:inherit]",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\s*[\r\n]+\s*/g, " "))}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      {...rest}
    />
  );
}
