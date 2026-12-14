import { useEffect, useRef } from "react";

/**
 * Bande qui défile de côté (onglets de pièce du devis, rayons du catalogue) :
 * pose data-more-start et data-more-end tant qu'il reste du contenu caché à
 * gauche ou à droite. La feuille de style en tire un fondu au bord concerné,
 * qui dit que la bande défile (constat 4 de l'audit du 14/12/2026).
 */
export function useScrollHint<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const max = el.scrollWidth - el.clientWidth;
      el.toggleAttribute("data-more-start", el.scrollLeft > 1);
      el.toggleAttribute("data-more-end", max > 1 && el.scrollLeft < max - 1);
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    ro?.observe(el);
    // Une pièce ajoutée ou renommée change la longueur de la bande.
    const mo = new MutationObserver(update);
    mo.observe(el, { childList: true, subtree: true, characterData: true });
    return () => {
      el.removeEventListener("scroll", update);
      ro?.disconnect();
      mo.disconnect();
    };
  }, []);
  return ref;
}
