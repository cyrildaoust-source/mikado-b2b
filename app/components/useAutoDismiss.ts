import { useEffect, useRef, useState, type FocusEvent } from "react";

/** Durée d'affichage d'un bandeau « Annuler » (Cyril, 08/12/2026 : il partait trop vite). */
export const UNDO_MS = 10000;

/** Sortie d'un bandeau : plus rapide que son entrée (mouvement.css, 13/12/2026). */
export const SORTIE_MS = 120;

/**
 * Ferme un bandeau passager après `ms`, compté depuis le dernier `token`.
 * Le compte s'arrête tant que la souris est dessus ou que le clavier y est,
 * et repart de zéro quand on le quitte. Les gestionnaires se posent sur le
 * bandeau : `<div {...pause}>`. Avant de le retirer, ils y posent
 * `data-sortie` le temps de son fondu de sortie.
 */
export function useAutoDismiss(
  token: unknown,
  onDismiss: () => void,
  ms = UNDO_MS,
) {
  const [hover, setHover] = useState(false),
    [focus, setFocus] = useState(false),
    [leaving, setLeaving] = useState(false);
  const dismiss = useRef(onDismiss);
  dismiss.current = onDismiss;
  const active = token !== null && token !== undefined && token !== false;
  useEffect(() => {
    if (!active || hover || focus) return;
    let out: ReturnType<typeof setTimeout> | undefined;
    const t = setTimeout(() => {
      setLeaving(true);
      out = setTimeout(() => dismiss.current(), SORTIE_MS);
    }, ms);
    return () => {
      clearTimeout(t);
      clearTimeout(out);
      setLeaving(false);
    };
  }, [token, active, hover, focus, ms]);
  useEffect(() => {
    if (active) return;
    setHover(false);
    setFocus(false);
  }, [active]);
  return {
    "data-sortie": leaving ? "" : undefined,
    onMouseEnter: () => setHover(true),
    onMouseLeave: () => setHover(false),
    onFocus: () => setFocus(true),
    onBlur: (e: FocusEvent<HTMLElement>) => {
      // SAFETY: relatedTarget d'un focusout est un Node du document ou null.
      if (!e.currentTarget.contains(e.relatedTarget as Node | null))
        setFocus(false);
    },
  };
}
