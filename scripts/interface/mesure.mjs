// Exécuté dans Chromium. Toute la page déroulable compte, même sous la fenêtre.
// Un mot et une commande valent chacun une unité. Un select fermé ne présente
// que son choix courant. Le texte réservé aux lecteurs d'écran ne pèse pas.
export function mesure(main) {
  function visible(element) {
    return element.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
      !element.closest(".visually-hidden, .sr-only, [hidden], script, style, noscript, template") &&
      element.getBoundingClientRect().width > 1;
  }

  const words = (s) => s.match(/\S+/gu)?.length ?? 0;
  let mots = 0;
  const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
  const range = document.createRange();

  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!n.data.trim() || n.parentElement.closest("select") || !visible(n.parentElement)) continue;
    range.selectNodeContents(n);

    if (range.getBoundingClientRect().width > 0) mots += words(n.data);
  }

  const controls = [...main.querySelectorAll("a[href], button, summary, input, select, textarea, [role=button]")].filter(visible);

  for (const el of controls) {
    if (el instanceof HTMLSelectElement) mots += words(el.selectedOptions[0]?.text || "");

    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      if (!["checkbox", "radio", "range", "file", "color"].includes(el.type)) mots += words(el.value || el.placeholder);
    }
  }

  return { mots, commandes: controls.length };
}
