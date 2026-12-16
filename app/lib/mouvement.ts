import { useEffect, useRef, useState } from "react";
import { jeton } from "../design/jetons";

const reduit = () =>
  typeof window !== "undefined" &&
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** Une vue à la fois, sans écriture de style permanente sur les champs. */
export function reveal(element: HTMLElement | null, kind: "open" | "close" | "page") {
  if (!element || reduit()) return;
  const opening = kind === "open";
  const start = opening ? { opacity: 0.6, translate: `0 ${jeton("--espace-moins-6")}` } : { opacity: 0.65 };
  element.animate?.([start, { opacity: 1, translate: "none" }], {
    duration: parseFloat(jeton(opening ? "--mvt-entree" : "--mvt-sortie")),
    easing: jeton("--mvt-courbe"),
  });
}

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
        { transform: `translateX(${jeton("--espace-moins-6")})` },
        { transform: `translateX(${jeton("--espace-5")})` },
        { transform: `translateX(${jeton("--espace-moins-3")})` },
        { transform: `translateX(${jeton("--espace-1")})` },
        { transform: "translateX(0)" },
      ],
      // Courbe et durée du skill animate (--mvt-courbe, sous 300 ms).
      { duration: 300, easing: "cubic-bezier(0.23, 1, 0.32, 1)" },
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

/**
 * Vrai pendant un rendu chaque fois que `valeur` change après le premier
 * affichage : sert de clé pour rejouer un mouvement (total du devis).
 */
export function useChangement<T>(valeur: T) {
  const premier = useRef(valeur);
  const [fois, setFois] = useState(0);
  useEffect(() => {
    if (Object.is(premier.current, valeur)) return;
    premier.current = valeur;
    setFois((f) => f + 1);
  }, [valeur]);
  return fois;
}

export { nommerPhoto } from "./photo-catalogue";
