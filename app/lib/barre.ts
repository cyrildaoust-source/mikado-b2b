/**
 * Bas de la barre du haut quand elle reste collée à l'écran (tablette et
 * téléphone), 0 sinon : ce qui passe dessous n'est pas visible.
 */
export function stickyBarBottom(): number {
  const bar = document.querySelector<HTMLElement>(".pro-nav, .architect-nav");
  if (!bar || !/sticky|fixed/.test(getComputedStyle(bar).position)) return 0;
  // Barre latérale de l'ordinateur : elle ne cache pas le haut de la page.
  if (bar.offsetWidth < window.innerWidth / 2) return 0;
  return bar.getBoundingClientRect().bottom;
}
