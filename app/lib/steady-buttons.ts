/**
 * Boutons qui ne bougent plus au clic (Cyril, 04/12/2026).
 *
 * Beaucoup de boutons changent de libellé pendant l'envoi
 * (« Enregistrer » → « Enregistrement… »). Le bouton changeait alors de
 * largeur et poussait ses voisins. Au moment de l'appui, on fixe sa
 * largeur actuelle comme minimum ; elle est relâchée quand le libellé
 * d'origine revient, ou au bout de 20 secondes.
 *
 * Un bouton qui change de classe change de rôle, pas seulement de libellé :
 * la largeur est relâchée aussi. Sans cela, « + Alternative » choisi dans le
 * catalogue du devis restait une large pilule vide autour du « + » rond
 * (Cyril, 08/12/2026).
 */
const HOLD_MS = 20_000;

function hold(el: HTMLElement) {
  if (el.dataset.steady) return;
  const width = el.getBoundingClientRect().width;
  if (!width) return;
  const label = el.textContent;
  const kind = el.className;
  el.dataset.steady = "1";
  // Largeur exacte, sans arrondi : arrondie au pixel, elle élargissait le
  // bouton de quelques dixièmes et poussait la rangée à l'ouverture d'une
  // fenêtre ou d'un popover (relecture 4, défaut 2).
  el.style.minWidth = `${width}px`;
  let timer = 0;
  const release = () => {
    observer.disconnect();
    window.clearTimeout(timer);
    delete el.dataset.steady;
    el.style.minWidth = "";
  };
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
    // Vignettes (bibliothèque du mood board) : leur libellé ne change pas,
    // et le figer le recentrait pendant 20 secondes (Cyril, 09/12/2026).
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
