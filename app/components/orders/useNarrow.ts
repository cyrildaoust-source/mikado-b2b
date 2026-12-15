import { useSyncExternalStore } from "react";

/** Vrai sous `max` px (640 : tiroir du bas et cartes). Faux au rendu serveur. */
export function useNarrow(max = 640) {
  const query = `(max-width: ${max - 0.02}px)`;
  return useSyncExternalStore(
    (notify) => {
      const m = matchMedia(query);
      m.addEventListener("change", notify);
      return () => m.removeEventListener("change", notify);
    },
    () => matchMedia(query).matches,
    () => false,
  );
}
