/**
 * Petits mouvements de l'outil pro (Cyril, 13/12/2026). Les styles sont dans
 * app/styles/mouvement.css ; ici, ce qui demande un peu de script.
 */
import { useEffect, useRef, useState } from "react";

const reduit = () =>
  typeof window !== "undefined" &&
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/**
 * Photo du catalogue : `data-charge` une fois l'image arrivée. Tant qu'il
 * manque, son cadre montre une silhouette. Une image déjà là avant
 * l'hydratation est marquée tout de suite. À poser en `ref`.
 */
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

/**
 * Secousse d'un champ refusé : brève, la dernière oscillation plus courte.
 * Rien si le système demande de réduire les animations.
 */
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

/**
 * Étapes d'une attente longue : la première tout de suite, puis la suivante
 * toutes les `every` ms, la dernière restant affichée. Des étapes vraies, dans
 * l'ordre où le serveur les fait.
 */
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

/**
 * Carte du catalogue cliquée : sa photo prend le nom que porte la photo de la
 * fiche produit, pour que le navigateur l'agrandisse de l'une à l'autre
 * (transition de vue). Un seul élément peut porter ce nom à la fois.
 */
export const PHOTO_FICHE = "fiche-photo";

export function nommerPhoto(e: { currentTarget: Element }) {
  document
    .querySelectorAll<HTMLElement>(".catalogue-photo img[style*='view-transition-name']")
    .forEach((img) => img.style.removeProperty("view-transition-name"));
  const img = e.currentTarget.querySelector<HTMLImageElement>(".catalogue-photo img");
  img?.style.setProperty("view-transition-name", PHOTO_FICHE);
  // La taille que la carte a vraiment chargée (300, 450 ou 600 px selon
  // l'écran) : la fiche la reprend comme photo d'attente, déjà en cache.
  photoCarte = img?.currentSrc || null;
}

let photoCarte: string | null = null;
const sansTaille = (url: string) => {
  try {
    const u = new URL(url, "http://x");
    u.searchParams.delete("width");
    return u.toString();
  } catch {
    return url;
  }
};
/** Photo de la carte d'où l'on vient, si c'est la même image que `url`. */
export function photoDeCarte(url: string | undefined): string | null {
  if (!url || !photoCarte) return null;
  return sansTaille(photoCarte) === sansTaille(url) ? photoCarte : null;
}
