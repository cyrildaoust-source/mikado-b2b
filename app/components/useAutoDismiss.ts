import { useEffect, useRef, useState, type FocusEvent } from "react";

export const UNDO_MS = 10000;

export const SORTIE_MS = 120;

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
      if (!e.currentTarget.contains(e.relatedTarget as Node | null))
        setFocus(false);
    },
  };
}
