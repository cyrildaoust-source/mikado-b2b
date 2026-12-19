import { useEffect, useRef, useState } from "react";
import { jeton } from "../design/jetons";

export function preferLightThumbnails() {
  if ("deviceMemory" in navigator && typeof navigator.deviceMemory === "number" && navigator.deviceMemory <= 2) return true;
  const connection = "connection" in navigator && navigator.connection;

  if (!connection || typeof connection !== "object") return false;

  // Certains navigateurs annoncent encore « 4g » à moins de 2 Mbit/s.
  const rate = "downlink" in connection ? Number(connection.downlink) : 0;
  return (rate > 0 && rate <= 2) ||
    ("saveData" in connection && connection.saveData === true) ||
    ("effectiveType" in connection && ["slow-2g", "2g", "3g"].includes(String(connection.effectiveType)));
}

export function twoColumnPhone() {
  return window.matchMedia(`(pointer: coarse) and (max-width: ${jeton("--rupture-520")})`).matches
    && !window.matchMedia(`(max-width: ${jeton("--rupture-300")})`).matches;
}

// WebKit peut signaler une durée nulle pour les images lazy. Utiliser les
// quatre vignettes prioritaires, toutes demandées à l'ouverture de la page.
export function thumbnailPlan(times: number[]) {
  if (times.length !== 4 || times.some((time) => !Number.isFinite(time) || time <= 0)) return 0;
  const [fastest, second, third, slowest] = [...times].sort((a, b) => a - b);
  // Sur un débit limité, les réponses s'étalent. Exiger deux écarts
  // indépendants pour écarter le cas d'une seule vignette lente ou en cache.
  if (slowest - fastest >= 350 && third - fastest >= 175 && slowest - second >= 175) return "compact";

  // Un balayage rapide peut atteindre la photo 23 en 250 ms. Ne prendre
  // de l'avance que si les quatre réponses sont tardives et rapprochées.
  if (fastest < 250 || slowest > 1000 || slowest - fastest > 200) return 0;

  // Six rangées couvrent le début du lot. Deux de plus sur une liaison très lente à répondre.
  return fastest >= 400 ? 16 : 12;
}

// WebKit laisse parfois les dernières images du premier lot en attente.
// Les demander dans l'ordre avant que les suivantes occupent la connexion.
function startInOrder(grid: HTMLUListElement, count: number) {
  for (let i = 0; i < count; i++) {
    const img = grid.children[i]?.querySelector("img");
    if (img && !img.complete && img.loading === "lazy") img.loading = "eager";
  }
}

export function anticipateSlowImages(grid: HTMLUListElement, prepare: (plan: number | "compact") => void) {
  const images = Array.from(grid.querySelectorAll("img"));
  const first = images.slice(0, 8);
  if (first.length < 8 || !performance.getEntriesByName) return;
  const stop = () => first.forEach((img) => img.removeEventListener("load", ready));
  const ready = () => {
    if (!first.every((img) => img.complete && img.naturalWidth)) return;
    stop();
    if (document.hidden || !twoColumnPhone() || preferLightThumbnails()) return;
    const durations = first.slice(0, 4).map((img) =>
      performance.getEntriesByName(img.currentSrc, "resource").at(-1)?.duration ?? 0,
    );
    const plan = thumbnailPlan(durations);
    if (!plan) return;
    if (plan !== "compact") startInOrder(grid, images.length);
    prepare(plan);
  };
  first.forEach((img) => img.addEventListener("load", ready));
  ready();
  return stop;
}

// Deux hauteurs d'écran, avec des bornes pour le paysage et les grands écrans.
export function thumbnailLead() {
  return Math.min(1800, Math.max(960, window.innerHeight * 2));
}

export function useThumbnailLead({ enabled, count, light, firstSwipe, firstTwo, lightenSecond, showPrepared }: {
  enabled: boolean;
  count: number;
  light: boolean;
  firstSwipe: boolean;
  firstTwo: number;
  lightenSecond: () => void;
  showPrepared?: () => void;
}) {
  const list = useRef<HTMLUListElement>(null);
  const watched = useRef(0);
  const observer = useRef<IntersectionObserver>();
  const [lead, setLead] = useState(0);

  useEffect(() => {
    if (!enabled || lead || typeof IntersectionObserver !== "function") return;
    const grid = list.current;
    let touch: Touch | undefined;
    const begin = (e: TouchEvent) => { touch = e.touches.length === 1 ? e.touches[0] : undefined; };
    const move = (e: TouchEvent) => {
      if (!touch || e.touches.length !== 1) return;
      const { clientX, clientY } = e.touches[0];
      if (touch.clientY - clientY > Math.max(6, Math.abs(touch.clientX - clientX))) start();
    };
    const stop = () => {
      window.removeEventListener("scroll", start);
      grid?.removeEventListener("touchstart", begin);
      grid?.removeEventListener("touchmove", move);
    };
    // Un balayage peut commencer avant le premier scroll sur mobile.
    // Grouper le montage du lot prêt et le démarrage de l'anticipation.
    const start = () => {
      stop();
      if (firstSwipe && grid && twoColumnPhone() && !preferLightThumbnails()) {
        // Départ avant le premier écran : ne pas encombrer le transfert en
        // cours. Le choix reste limité au deuxième lot et ne change jamais
        // les sources des cartes déjà présentes.
        if (grid.children[3]?.querySelector("img")?.complete === false) lightenSecond();
        startInOrder(grid, firstTwo);
      }
      setLead(thumbnailLead());
      showPrepared?.();
    };
    window.addEventListener("scroll", start, { passive: true });
    if (firstSwipe) {
      grid?.addEventListener("touchstart", begin, { passive: true });
      grid?.addEventListener("touchmove", move, { passive: true });
    }
    // Sur HTML déjà visible, le geste a pu se terminer avant l'hydratation.
    if (window.scrollY > 0) start();

    return stop;
  }, [enabled, lead, firstSwipe, firstTwo, lightenSecond, showPrepared]);

  useEffect(() => {
    if (!lead || light) return;
    const ahead = new IntersectionObserver((entries) => {
      for (const { target, isIntersecting } of entries) {
        if (!isIntersecting || !(target instanceof HTMLImageElement)) continue;
        ahead.unobserve(target);
        if (!target.complete) target.loading = "eager";
      }
    }, { rootMargin: `0px 0px ${lead}px` });
    observer.current = ahead;

    return () => {
      ahead.disconnect();
      observer.current = undefined;
      watched.current = 0;
    };
  }, [lead, light]);

  useEffect(() => {
    if (!list.current || !observer.current) return;
    const children = list.current.children;
    for (let i = watched.current; i < count; i++) {
      const image = children[i]?.querySelector("img");
      if (image && !image.complete && image.loading === "lazy") observer.current.observe(image);
    }
    watched.current = count;
  }, [lead, count]);

  return { list, lead };
}
