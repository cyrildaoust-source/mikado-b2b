import { useEffect, type RefObject } from "react";

// Texte d'aide d'un champ de recherche : le plus long des textes proposés qui
// tient dans le champ, recalculé quand le champ change de largeur. Sur petit
// téléphone, la recherche partage sa ligne avec d'autres commandes et le texte
// complet serait coupé en plein mot. Changer le texte d'aide ne déplace rien.
// Sans script, le champ garde le premier texte (celui du rendu serveur).
export function useAideCourte(
  ref: RefObject<HTMLInputElement | null>,
  textes: string[],
) {
  const cle = textes.join("\u0000");
  useEffect(() => {
    const input = ref.current;
    if (!input || textes.length < 2) return;
    const ctx = document.createElement("canvas").getContext("2d");
    if (!ctx) return;
    const choisir = () => {
      const cs = getComputedStyle(input);
      ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      const place =
        input.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      input.placeholder =
        textes.find((t) => ctx.measureText(t).width <= place) ?? textes[textes.length - 1];
    };
    choisir();
    const ro = new ResizeObserver(choisir);
    ro.observe(input);
    // La police d'interface peut arriver après le premier calcul.
    document.fonts?.ready.then(choisir).catch(() => {});
    return () => {
      ro.disconnect();
      input.placeholder = textes[0];
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cle]);
}
