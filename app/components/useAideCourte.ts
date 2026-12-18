import { useEffect, type RefObject } from "react";

/** Le premier (le plus complet) des textes qui tient dans `place` ; à défaut,
 *  le dernier, le plus court. */
export function choisirAide(
  textes: string[],
  place: number,
  largeur: (texte: string) => number,
): string {
  return textes.find((t) => largeur(t) <= place) ?? textes[textes.length - 1];
}

// Texte d'aide d'un champ de recherche : le plus long des textes proposés qui
// tient dans le champ, recalculé quand le champ change de largeur. Sur petit
// téléphone, la recherche partage sa ligne avec d'autres commandes et le texte
// complet serait coupé en plein mot. Changer le texte d'aide ne déplace rien.
// Sans script, le champ garde le premier texte (celui du rendu serveur).
export function useAideCourte(
  ref: RefObject<HTMLInputElement | null>,
  textes: string[],
  champ = "",
) {
  const cle = textes.join("\u0000");
  useEffect(() => {
    const input = ref.current;
    if (!input || textes.length < 2) return;
    const ctx = document.createElement("canvas").getContext("2d");
    if (!ctx) return;
    let active = true;
    const choisir = () => {
      if (!active) return;
      const cs = getComputedStyle(input);
      ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      const place =
        input.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      input.placeholder = choisirAide(textes, place, (t) => ctx.measureText(t).width);
    };
    choisir();
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(choisir) : null;
    ro?.observe(input);
    // La police d'interface peut arriver après le premier calcul.
    document.fonts?.ready.then(choisir).catch(() => {});
    return () => {
      active = false;
      ro?.disconnect();
      input.placeholder = textes[0];
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref, cle, champ]);
}
