const HOLD_MS = 20_000;

function hold(el: HTMLElement) {
  if (el.dataset.steady) return;
  const width = el.getBoundingClientRect().width;
  if (!width) return;
  const label = el.textContent;
  const kind = el.className;
  const viewport = window.innerWidth;
  const previous = el.style.minWidth;
  el.dataset.steady = "1";
  // Arrondir au pixel supérieur peut renvoyer le bouton à la ligne entre
  // l'appui et le relâchement, ce qui annule le clic.
  el.style.minWidth = `min(${width}px, 100%)`;
  let timer = 0;
  const release = () => {
    observer.disconnect();
    window.removeEventListener("resize", onResize);
    window.clearTimeout(timer);
    delete el.dataset.steady;
    el.style.minWidth = previous;
  };
  const onResize = () => {
    if (window.innerWidth !== viewport) release();
  };
  window.addEventListener("resize", onResize);
  const observer = new MutationObserver(() => {
    if (!el.isConnected || el.textContent === label || el.className !== kind) release();
  });
  observer.observe(el, {
    childList: true,
    characterData: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["class"],
  });
  timer = window.setTimeout(release, HOLD_MS);
}

export function installSteadyButtons(): () => void {
  const onDown = (e: Event) => {
    const t = e.target;
    if (!(t instanceof Element)) return;
    const el = t.closest<HTMLElement>("button, a.button, label.button");
    if (el && !el.classList.contains("text-button") && !el.closest("[data-no-steady]")) hold(el);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") onDown(e);
  };
  document.addEventListener("pointerdown", onDown, true);
  document.addEventListener("keydown", onKey, true);
  return () => {
    document.removeEventListener("pointerdown", onDown, true);
    document.removeEventListener("keydown", onKey, true);
  };
}
