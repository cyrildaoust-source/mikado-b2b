/**
 * Focus posé par le code (ouverture d'une feuille, d'une fenêtre) : Chrome y
 * dessine l'anneau même après un toucher ou un clic (relecture 2, défaut 40).
 * L'outil retient la dernière façon d'agir ; après la souris ou le doigt, le
 * focus d'ouverture est posé sans anneau. Au clavier, l'anneau reste.
 */
let pointer = false;
if (typeof document !== "undefined") {
  document.addEventListener("pointerdown", () => (pointer = true), true);
  document.addEventListener("keydown", () => (pointer = false), true);
}

/** Vrai si la dernière action venait d'un pointeur (souris, doigt, stylet). */
export function lastWasPointer() {
  return pointer;
}

const TABBABLE =
  'button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * À brancher sur `onOpenAutoFocus` d'un contenu Radix. Après un pointeur :
 * focus sur `[data-autofocus]`, sinon le premier contrôle (hors liens, comme
 * Radix), sans anneau.
 */
export function quietOpenFocus(e: Event) {
  if (!pointer) return;
  const root = e.currentTarget instanceof HTMLElement ? e.currentTarget : null;
  if (!root) return;
  const target =
    root.querySelector<HTMLElement>("[data-autofocus]") ??
    root.querySelector<HTMLElement>(TABBABLE) ??
    root;
  e.preventDefault();
  target.focus({ preventScroll: true, focusVisible: false } as FocusOptions);
}
