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

/**
 * Rangée d'onglets qui défile (Tabs, NavTabs ; relecture 2, défaut 19, modèle
 * M6) : le fondu au bord de `useScrollHint`, et l'onglet actif ramené dans la
 * vue quand il change, sans faire défiler la page.
 */
export function useTabStrip<T extends HTMLElement>() {
  const ref = useScrollHint<T>();
  const last = useRef<Element | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const show = () => {
      const on = el.querySelector('[data-state="active"], [aria-current="page"]');
      if (!on || on === last.current) return;
      last.current = on;
      const r = on.getBoundingClientRect();
      const box = el.getBoundingClientRect();
      const a = r.left - box.left + el.scrollLeft;
      const b = a + r.width;
      const pad = 32;
      if (a < el.scrollLeft) el.scrollLeft = Math.max(0, a - pad);
      else if (b > el.scrollLeft + el.clientWidth) el.scrollLeft = b - el.clientWidth + pad;
    };
    show();
    const mo = new MutationObserver(show);
    mo.observe(el, { subtree: true, attributes: true, attributeFilter: ["data-state", "aria-current"] });
    return () => mo.disconnect();
  }, [ref]);
  return ref;
}

/** Classes du fondu : à poser sur l'élément qui porte la ref de `useTabStrip`. */
export const TAB_STRIP_FADE =
  "max-w-full overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden data-more-end:mask-r-from-[calc(100%-2rem)] data-more-start:mask-l-from-[calc(100%-2rem)]";
