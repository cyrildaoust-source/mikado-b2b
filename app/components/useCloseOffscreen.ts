import { type RefObject, useEffect } from "react";
import { stickyBarBottom } from "../lib/barre";

// Rendre les commandes masquées accessibles dès que le bouton et la liste
// sont tous les deux hors écran, sans interrompre la lecture de la liste.
export function useCloseOffscreen(ref: RefObject<HTMLDetailsElement | null>, open: boolean) {
  useEffect(() => {
    const menu = ref.current;
    if (!open || !menu?.open) return;
    // Une bande de moins de 24 px sous la navigation ne suffit plus
    // pour toucher le bouton. Rendre alors la barre du devis accessible.
    const top = stickyBarBottom();
    const visible = new Set<Element>();
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) visible.add(entry.target);
        else visible.delete(entry.target);
      }
      if (!visible.size) menu.open = false;
    }, { rootMargin: `-${top ? top + 24 : 0}px 0px 0px` });
    for (const part of menu.children) observer.observe(part);
    return () => observer.disconnect();
  }, [ref, open]);
}
