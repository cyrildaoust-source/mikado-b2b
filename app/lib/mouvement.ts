import { useEffect, useRef, useState } from "react";

const reduit = () =>
  typeof window !== "undefined" &&
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

export function marquerChargee(img: HTMLImageElement | null) {
  if (!img) return;
  const fait = () => {
    img.dataset.charge = "";
  };
  if (img.complete) fait();
  else {
    img.addEventListener("load", fait, { once: true });
    img.addEventListener("error", fait, { once: true });
  }
}

export function secouer(...elements: (Element | null | undefined)[]) {
  if (reduit()) return;
  for (const el of elements)
    el?.animate?.(
      [
        { transform: "translateX(0)" },
        { transform: "translateX(-6px)" },
        { transform: "translateX(5px)" },
        { transform: "translateX(-3px)" },
        { transform: "translateX(1px)" },
        { transform: "translateX(0)" },
      ],
      { duration: 320, easing: "ease-out" },
    );
}

export function useEtapes(actif: boolean, etapes: string[], every = 1500) {
  const [n, setN] = useState(0);
  useEffect(() => {
    setN(0);
    if (!actif) return;
    const t = setInterval(() => setN((i) => Math.min(i + 1, etapes.length - 1)), every);
    return () => clearInterval(t);
  }, [actif, etapes.length, every]);
  return etapes[n];
}

export function useChangement(valeur: unknown) {
  const premier = useRef(valeur);
  const [fois, setFois] = useState(0);
  useEffect(() => {
    if (Object.is(premier.current, valeur)) return;
    premier.current = valeur;
    setFois((f) => f + 1);
  }, [valeur]);
  return fois;
}

export const PHOTO_FICHE = "fiche-photo";

export function nommerPhoto(e: { currentTarget: Element }) {
  document
    .querySelectorAll<HTMLElement>(".catalogue-photo img[style*='view-transition-name']")
    .forEach((img) => img.style.removeProperty("view-transition-name"));
  e.currentTarget
    .querySelector<HTMLElement>(".catalogue-photo img")
    ?.style.setProperty("view-transition-name", PHOTO_FICHE);
}
