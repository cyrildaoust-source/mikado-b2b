import { useEffect } from "react";
import { stickyBarBottom } from "../lib/barre";

const selector = "details:is(.action-menu, .brand-picker)";

export function openMenus() {
  return document.querySelectorAll<HTMLDetailsElement>(selector + "[open]");
}

function bounds(menu: HTMLDetailsElement) {
  const view = window.visualViewport;
  const x = view?.offsetLeft ?? 0;
  const y = view?.offsetTop ?? 0;
  let left = x + 8;
  let right = x + (view?.width ?? window.innerWidth) - 8;
  let top = Math.max(y, stickyBarBottom()) + 8;
  let bottom = y + (view?.height ?? window.innerHeight) - 8;
  for (let el = menu.parentElement; el && el !== document.body; el = el.parentElement) {
    const style = getComputedStyle(el);
    if (!/auto|scroll/.test(style.overflowX + style.overflowY)) continue;
    const rect = el.getBoundingClientRect();
    left = Math.max(left, rect.left);
    right = Math.min(right, rect.right);
    top = Math.max(top, rect.top);
    bottom = Math.min(bottom, rect.bottom);
  }
  return { left, right, top, bottom };
}

function place(menu: HTMLDetailsElement) {
  const panel = menu.querySelector<HTMLElement>(":scope > div");
  if (!panel) return;
  if (!menu.open) {
    panel.style.height = "";
    panel.classList.remove("menu-placed");
    return;
  }

  const { left, right, top, bottom } = bounds(menu);
  panel.classList.remove("flip", "menu-up");
  panel.style.height = "";
  panel.style.maxHeight = "";
  panel.style.translate = "";
  // L'échelle de la transition d'ouverture fausserait les mesures.
  panel.style.transition = "none";
  const overflow = (r: DOMRect) => Math.max(0, r.right - right) + Math.max(0, left - r.left);
  const first = panel.getBoundingClientRect();
  if (overflow(first) > 0) {
    panel.classList.add("flip");
    if (overflow(panel.getBoundingClientRect()) > overflow(first)) panel.classList.remove("flip");
    const r = panel.getBoundingClientRect();
    const dx = r.left < left ? left - r.left : Math.min(0, right - r.right);
    if (dx) panel.style.translate = `${Math.round(dx)}px 0`;
  }

  const trigger = (menu.querySelector("summary") ?? menu).getBoundingClientRect();
  const below = bottom - trigger.bottom - 6;
  const above = trigger.top - top - 6;
  // Les menus du compte et de la barre de sélection s'ouvrent déjà vers le haut.
  const up = first.top < trigger.top;
  if (!up && panel.offsetHeight > below && above > below) panel.classList.add("menu-up");
  const room = up || panel.classList.contains("menu-up") ? above : below;
  const limit = parseFloat(getComputedStyle(panel).maxHeight);
  panel.style.maxHeight = `${Math.max(0, Math.min(room, Number.isNaN(limit) ? Infinity : limit))}px`;
  // Une liste ouverte vers le haut ne doit pas faire descendre sa
  // recherche lorsque les options filtrées deviennent moins nombreuses.
  if (panel.classList.contains("menu-up") && panel.classList.contains("brand-picker-list"))
    panel.style.height = `${panel.offsetHeight}px`;
  panel.classList.add("menu-placed");
  panel.style.transition = "";
}

export function useMenus(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const open = openMenus();
      // Échap ne doit pas refermer aussi le volet qui contient la liste.
      if (open.length) e.stopImmediatePropagation();
      open.forEach((menu) => {
        menu.open = false;
        menu.querySelector("summary")?.focus({ preventScroll: true });
      });
    };
    const closeOutside = (e: Event) => {
      const target = e.target;
      if (!(target instanceof Node)) return;
      openMenus().forEach((menu) => {
        if (!menu.contains(target)) menu.open = false;
      });
    };
    // RowMenu ne monte son panneau qu'après l'événement toggle.
    const children = new MutationObserver((changes) => {
      for (const { target } of changes) {
        if (target instanceof HTMLDetailsElement && target.open) place(target);
      }
    });
    const onToggle = (e: Event) => {
      const menu = e.target;
      if (!(menu instanceof HTMLDetailsElement) || !menu.matches(selector)) return;
      if (menu.open) {
        openMenus().forEach((m) => {
          if (m !== menu) m.open = false;
        });
        children.disconnect();
        if (!menu.querySelector(":scope > div")) children.observe(menu, { childList: true });
      }
      place(menu);
    };
    const resize = () => openMenus().forEach(place);
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    document.addEventListener("toggle", onToggle, true);
    window.addEventListener("resize", resize);
    window.visualViewport?.addEventListener("resize", resize);
    document.documentElement.classList.add("menus-places");
    resize();
    return () => {
      children.disconnect();
      document.documentElement.classList.remove("menus-places");
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
      document.removeEventListener("toggle", onToggle, true);
      window.removeEventListener("resize", resize);
      window.visualViewport?.removeEventListener("resize", resize);
    };
  }, [enabled]);
}
