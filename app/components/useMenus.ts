import { useEffect, useLayoutEffect, useRef } from "react";
import { useLocation, useNavigationType } from "react-router";
import { stickyBarBottom } from "../lib/barre";

const useClientLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;
const MENU = "details:is(.action-menu, .brand-picker)";

export function openMenus() {
  return document.querySelectorAll<HTMLDetailsElement>(MENU + "[open]");
}

// Un menu peut être fermé ou remplacé pendant le chargement à la demande.
const pending = new WeakMap<HTMLElement, symbol>();

export function placeMenu(panel: HTMLDivElement | null, preserveSearch = false) {
  const menu = panel?.parentElement;
  if (!panel || !(menu instanceof HTMLDetailsElement) || !menu.open) return;
  // Dans la barre fixe, le menu « Plus » a déjà sa place sous le bouton.
  if (menu.closest(".architect-pages")) {
    panel.classList.add("menu-placed");
    return;
  }
  const anchor = menu.querySelector("summary") ?? menu;
  const token = Symbol();
  pending.set(panel, token);
  const current = () => menu.open && panel.isConnected && pending.get(panel) === token;
  void import("@floating-ui/dom").then(async ({ computePosition, flip, offset, shift, size }) => {
    if (!current()) return;
    const picker = menu.matches(".brand-picker");
    const placed = panel.classList.contains("menu-placed");
    const keep = preserveSearch && placed && picker && panel.querySelector(".picker-search");
    const previousTop = keep && panel.classList.contains("menu-up") ? parseFloat(panel.style.top) : NaN;
    const scrollTop = panel.scrollTop;
    panel.style.transition = "none";
    panel.style.maxWidth = panel.style.maxHeight = "";
    // Le clavier mobile peut disparaître alors que la recherche est filtrée.
    // Garder le bord supérieur de la liste à la même place dans ce cas.
    if (!keep || !panel.classList.contains("menu-up")) panel.style.height = "";
    const css = getComputedStyle(panel);
    const height = parseFloat(css.maxHeight) || Infinity;
    const width = parseFloat(css.maxWidth) || Infinity;
    const above = keep ? panel.classList.contains("menu-up") : menu.matches(".product-layout .price-view-menu, .catalogue-dock .action-menu");
    // Aligner le bord droit sur le bouton de la ligne. Un retrait de 8 px
    // laisserait dépasser une bande cliquable du bouton de la ligne suivante.
    const padding = { top: stickyBarBottom() + 8, bottom: 8, left: 8, right: menu.matches(".row-menu") ? 0 : 8 };
    const { x, y, placement } = await computePosition(anchor, panel, {
      strategy: css.position === "fixed" ? "fixed" : "absolute",
      placement: picker ? (above ? "top-start" : "bottom-start") : (above ? "top-end" : "bottom-end"),
      middleware: [
        offset(4),
        flip({ padding, crossAxis: false }),
        // Si le clavier recouvre le bouton, la recherche et la première
        // option doivent rester accessibles dans la partie visible.
        shift({ padding, crossAxis: !!keep }),
        size({ padding, apply({ availableWidth, availableHeight }) {
          if (!current()) return;
          panel.style.maxWidth = Math.max(0, Math.min(availableWidth, width)) + "px";
          panel.style.maxHeight = Math.max(0, Math.min(availableHeight, height)) + "px";
        }}),
      ],
    });
    if (!current()) return;
    const up = placement.startsWith("top");
    // Quand le clavier se ferme, la liste au-dessus du bouton retrouve de
    // l’espace. Ne pas entraîner le champ de recherche vers le bas avec elle.
    const top = up && Number.isFinite(previousTop) && panel.getBoundingClientRect().top >= padding.top
      ? Math.min(y, previousTop)
      : y;
    if (picker && up) panel.style.height = panel.offsetHeight + "px";
    Object.assign(panel.style, { left: x + "px", top: top + "px", bottom: "auto", right: "auto", transition: "" });
    panel.classList.toggle("menu-up", up);
    panel.scrollTop = scrollTop;
    panel.classList.add("menu-placed");
    if (picker && !placed && window.matchMedia("(hover: hover) and (pointer: fine)").matches)
      panel.querySelector<HTMLInputElement>(".picker-search")?.focus({ preventScroll: true });
  }).catch(() => {
    // Le positionnement CSS de base reste utilisable hors ligne.
    if (current()) panel.style.transition = "";
  }).finally(() => {
    if (current()) panel.classList.add("menu-placed");
  });
}

export function useMenus(enabled = true) {
  const { key } = useLocation();
  const navigation = useNavigationType();
  const previousKey = useRef(key);
  useClientLayoutEffect(() => {
    // Un rayon peut réutiliser le menu du précédent. Le fermer à l’arrivée,
    // sauf quand les filtres remplacent l’adresse pendant la sélection.
    if (enabled && previousKey.current !== key && navigation !== "REPLACE")
      openMenus().forEach((menu) => (menu.open = false));
    previousKey.current = key;
  }, [enabled, key, navigation]);

  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const open = openMenus();
      // Un seul niveau par Échap, même dans le volet du catalogue.
      if (open.length) e.stopImmediatePropagation();
      open.forEach((menu) => {
        menu.open = false;
        menu.querySelector("summary")?.focus({ preventScroll: true });
      });
    };
    const closeOutside = (e: PointerEvent | FocusEvent) => {
      const target = e.target;
      if (!(target instanceof Node)) return;
      openMenus().forEach((menu) => {
        if (!menu.contains(target)) menu.open = false;
      });
    };
    const panelOf = (menu: HTMLDetailsElement) => menu.querySelector<HTMLDivElement>(":scope > div");
    const onToggle = (e: Event) => {
      const menu = e.target;
      if (!(menu instanceof HTMLDetailsElement) || !menu.matches(MENU)) return;
      const panel = panelOf(menu);
      if (!menu.open) {
        if (panel) {
          pending.delete(panel);
          // Agrandir une liste fermée rogne son scrollTop. Garder sa hauteur
          // jusqu’à ce que placeMenu puisse relever la position à restaurer.
          if (!menu.matches(".brand-picker")) panel.style.height = panel.style.maxHeight = "";
          for (const key of ["max-width", "top", "left", "bottom", "right", "transition"])
            panel.style.removeProperty(key);
          panel.classList.remove("menu-placed", "menu-up");
        }
        return;
      }
      openMenus().forEach((other) => {
        if (other !== menu) other.open = false;
      });
      placeMenu(panel);
    };
    let width = window.innerWidth;
    const reposition = () => {
      const sameWidth = window.innerWidth === width;
      width = window.innerWidth;
      openMenus().forEach((menu) => placeMenu(panelOf(menu), sameWidth));
    };
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    document.addEventListener("toggle", onToggle, true);
    window.addEventListener("resize", reposition);
    window.visualViewport?.addEventListener("resize", reposition);
    document.documentElement.classList.add("menus-places");
    reposition();
    return () => {
      document.documentElement.classList.remove("menus-places");
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
      document.removeEventListener("toggle", onToggle, true);
      window.removeEventListener("resize", reposition);
      window.visualViewport?.removeEventListener("resize", reposition);
    };
  }, [enabled]);
}
