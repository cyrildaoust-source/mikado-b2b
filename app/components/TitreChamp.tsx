import { useLayoutEffect, useRef, type TextareaHTMLAttributes } from "react";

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
    // Outil pro : le navigateur ajuste lui-même la hauteur (field-sizing,
    // sans-sauts.css), le titre arrive à sa taille dès l'affichage, sans
    // grandir après le chargement et pousser la page. Ailleurs (app intégrée
    // à l'admin Shopify, navigateurs anciens), le script mesure.
    if (!e || getComputedStyle(e).getPropertyValue("field-sizing") === "content") return;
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
    <textarea
      ref={ref}
      rows={1}
      className={["titre-champ", className].filter(Boolean).join(" ")}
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
