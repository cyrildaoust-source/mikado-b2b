import { useEffect, useLayoutEffect, useRef } from "react";
import { useLocation, useNavigationType } from "react-router";
import { stickyBarBottom } from "../lib/barre";

const useClientLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;
const MENU = "details:is(.action-menu, .brand-picker)";

export function openMenus() {
  return document.querySelectorAll<HTMLDetailsElement>(MENU + "[open]");
}

function bounds(panel: HTMLElement) {
  const viewport = window.visualViewport;
  const x = viewport?.offsetLeft ?? 0;
  let left = x + 8;
  let right = x + (viewport?.width ?? document.documentElement.clientWidth) - 8;
  let top = Math.max(stickyBarBottom(), viewport?.offsetTop ?? 0) + 8;
  let bottom = (viewport ? viewport.offsetTop + viewport.height : window.innerHeight) - 8;
  if (getComputedStyle(panel).position !== "fixed") {
    for (let el = panel.parentElement; el && el !== document.body; el = el.parentElement) {
      const style = getComputedStyle(el);
      if (!/auto|scroll/.test(style.overflowX + style.overflowY)) continue;
      const rect = el.getBoundingClientRect();
      left = Math.max(left, rect.left);
      right = Math.min(right, rect.right);
      top = Math.max(top, rect.top);
      bottom = Math.min(bottom, rect.bottom);
    }
  }
  return { left, right, top, bottom };
}

export function placeMenu(panel: HTMLDivElement | null, preserveSearch = false) {
  const menu = panel?.parentElement;
  if (!panel || !(menu instanceof HTMLDetailsElement) || !menu.open) return;
  // Lever la limite de hauteur pour la mesure peut ramener la liste vers
  // le haut. Rétablir sa position une fois la hauteur définitive appliquée.
  const scrollTop = panel.scrollTop;
  const searchTop = preserveSearch && panel.classList.contains("menu-placed") && panel.querySelector(".picker-search")
    ? panel.getBoundingClientRect().top
    : null;
  // Mesurer le cadre final, sans l'échelle ni le décalage de @starting-style.
  panel.style.transition = "none";
  panel.classList.remove("flip", "menu-up");
  panel.style.maxHeight = "";
  if (menu.matches(".brand-picker")) panel.style.height = "";
  panel.style.maxWidth = "";
  panel.style.translate = "";
  const { left, right, top, bottom } = bounds(panel);
  const css = getComputedStyle(panel);
  const maxWidth = parseFloat(css.maxWidth);
  const maxHeight = parseFloat(css.maxHeight);
  panel.style.maxWidth = Math.min(right - left, Number.isNaN(maxWidth) ? Infinity : maxWidth) + "px";
  const overflow = (r: DOMRect) => Math.max(0, r.right - right) + Math.max(0, left - r.left);
  let dx = 0;
  const first = panel.getBoundingClientRect();
  if (overflow(first)) {
    panel.classList.add("flip");
    if (overflow(panel.getBoundingClientRect()) > overflow(first)) panel.classList.remove("flip");
    const r = panel.getBoundingClientRect();
    dx = Math.round(Math.max(left - r.left, Math.min(0, right - r.right)));
  }

  const anchor = (menu.querySelector("summary") ?? menu).getBoundingClientRect();
  const rect = panel.getBoundingClientRect();
  const above = anchor.top - top - 6;
  const below = bottom - rect.top;
  const opensUp = rect.top < anchor.top;
  // Sur une fiche, laisser les choix de finition visibles sous les prix.
  const aboveProduct = menu.matches(".product-layout .price-view-menu") && above >= rect.height;
  // À l’apparition du clavier virtuel, conserver le champ sous le doigt.
  // Le remonter juste assez pour laisser le champ et une option accessibles.
  const minSearchHeight = 120;
  const up = searchTop === null
    ? aboveProduct || (rect.height > below && above > below)
    : searchTop < anchor.top || (below < minSearchHeight && above > below);
  if (!opensUp && up) panel.classList.add("menu-up");
  const limit = up ? Math.min(bottom, anchor.top - 4) : bottom;
  const y = searchTop === null ? null : Math.max(top, Math.min(searchTop, limit - minSearchHeight));
  const room = y !== null ? limit - y : opensUp || up ? above : below;
  panel.style.maxHeight = Math.max(0, Math.min(room, Number.isNaN(maxHeight) ? Infinity : maxHeight)) + "px";
  // Une liste ancrée en bas garde son bord supérieur, même quand les
  // résultats ou le bouton « Tout désélectionner » changent sa hauteur.
  if (menu.matches(".brand-picker") && up)
    panel.style.height = y === null ? panel.getBoundingClientRect().height + "px" : panel.style.maxHeight;
  const dy = y === null ? 0 : y - panel.getBoundingClientRect().top;
  if (dx || dy) panel.style.translate = `${dx}px ${dy}px`;
  panel.classList.add("menu-placed");
  if (scrollTop) panel.scrollTop = scrollTop;
  if (searchTop === null) panel.style.transition = "";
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
          panel.style.height = "";
          panel.classList.remove("menu-placed");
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
