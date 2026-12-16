import { useEffect, useRef, type RefObject } from "react";

const FOCUSABLE =
  'a[href], button:not(:disabled), input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

/**
 * Fenêtre faite d'un `div role="dialog"` (carnet) : le focus y entre, Tab
 * reste dedans, Échap ferme, et le focus revient au bouton qui l'a ouverte
 * (skill fixing-accessibility, « focus and dialogs »).
 */
export function useDialogFocus(
  ref: RefObject<HTMLElement | null>,
  onClose: () => void,
  /** Élément qui reçoit le focus à l'ouverture, sinon le premier qui le peut. */
  initial?: string,
) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    const focused = document.activeElement;
    const trigger = focused?.closest('[role="menu"]')?.getAttribute("aria-labelledby");
    const opener = trigger ? document.getElementById(trigger) : focused instanceof HTMLElement ? focused : null;
    (
      (initial && box.querySelector<HTMLElement>(initial)) ||
      box.querySelector<HTMLElement>(FOCUSABLE)
    )?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close.current();
        return;
      }
      if (e.key !== "Tab") return;
      const items = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)];
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      const inside = box.contains(document.activeElement);
      if (e.shiftKey && (document.activeElement === first || !inside)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !inside)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      if (!opener?.isConnected) return;
      // Ouvreur rangé dans un menu refermé : le focus revient au bouton du menu.
      const menu = opener.closest("details:not([open])");
      (menu?.querySelector<HTMLElement>("summary") ?? opener).focus({
        preventScroll: true,
      });
    };
  }, [ref, initial]);
}
