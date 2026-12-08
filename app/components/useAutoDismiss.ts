import { useEffect, useRef, useState, type FocusEvent } from "react";

/** Durée d'affichage d'un bandeau « Annuler » (Cyril, 08/12/2026 : il partait trop vite). */
export const UNDO_MS = 10000;

/**
 * Ferme un bandeau passager après `ms`, compté depuis le dernier `token`.
 * Le compte s'arrête tant que la souris est dessus ou que le clavier y est,
 * et repart de zéro quand on le quitte. Les gestionnaires se posent sur le
 * bandeau : `<div {...pause}>`.
 */
export function useAutoDismiss(
  token: unknown,
  onDismiss: () => void,
  ms = UNDO_MS,
) {
  const [hover, setHover] = useState(false),
    [focus, setFocus] = useState(false);
  const dismiss = useRef(onDismiss);
  dismiss.current = onDismiss;
  const active = token !== null && token !== undefined && token !== false;
  useEffect(() => {
    if (!active || hover || focus) return;
    const t = setTimeout(() => dismiss.current(), ms);
    return () => clearTimeout(t);
  }, [token, active, hover, focus, ms]);
  useEffect(() => {
    if (active) return;
    setHover(false);
    setFocus(false);
  }, [active]);
  return {
    onMouseEnter: () => setHover(true),
    onMouseLeave: () => setHover(false),
    onFocus: () => setFocus(true),
    onBlur: (e: FocusEvent<HTMLElement>) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null))
        setFocus(false);
    },
  };
}
