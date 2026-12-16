import { useEffect, useLayoutEffect, useRef } from "react";
import { useLocation, useNavigation, useNavigationType, useSubmit } from "react-router";

const useClientLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

// Hauteur des listes quittées, limitée aux dernières entrées de cet onglet.
type OpenedLink = { href: string; keyboard: boolean };
const saved = new Map<string, { width: number; viewportHeight: number; height: string; link?: OpenedLink }>();

/** preventScrollReset ne peut pas conserver la position si les résultats
 * deviennent plus courts que la partie de la page déjà parcourue. */
export function useStableFilters(shelf = "") {
  const page = useRef<HTMLElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const pending = useRef(false);
  const height = useRef(0);
  const submit = useSubmit();
  const destination = useNavigation().location;
  const changingSelection = useRef(false);
  const deferredForm = useRef<HTMLFormElement | null>(null);
  const { key, search } = useLocation();
  const currentKey = useRef(key);
  const currentShelf = useRef(shelf);
  const openedLink = useRef<OpenedLink>();
  const linkFilters = useRef<URLSearchParams | null>(null);
  const navigationType = useNavigationType();

  // Le retour de fiche doit retrouver la hauteur avant que ScrollRestoration
  // ne rétablisse le défilement, y compris pour un seul résultat.
  useClientLayoutEffect(() => {
    const main = page.current;
    // Retirer la réserve seulement en changeant de rayon. React peut rejouer
    // les effets après le retour et une page même brièvement plus courte
    // ramène alors le défilement au bas de la liste.
    if (currentShelf.current !== shelf) main?.style.removeProperty("min-height");
    currentShelf.current = shelf;
    // Les filtres remplacent l'adresse pendant la frappe. Un lien ou un
    // retour dans l'historique, lui, doit restaurer les cases de cette URL.
    if (currentKey.current !== key && (navigationType !== "REPLACE" || linkFilters.current)) {
      const form = main?.querySelector<HTMLFormElement>("form.catalogue-filters, form.list-toolbar");
      // Un reset natif laisse React sur la dernière valeur saisie. Il peut
      // alors ignorer la même recherche ou la même case après « Tout effacer ».
      for (const input of form?.querySelectorAll<HTMLInputElement>("input[name]") ?? []) {
        if (input.type === "checkbox") input.checked = input.defaultChecked;
        if (input.type === "search") input.value = input.defaultValue;
      }
      const params = new URLSearchParams(search);
      for (const select of form?.querySelectorAll("select") ?? []) {
        const value = params.get(select.name);
        select.value = [...select.options].find((o) => o.value === value)?.value ?? select.options[0].value;
      }
    }
    // « Tout effacer » et le retour au catalogue depuis une recherche
    // vide gardent le défilement, mais rendent à la grille sa pleine hauteur.
    if (currentKey.current !== key && navigationType === "PUSH" && main?.style.minHeight)
      reserve(main.querySelector<HTMLElement>(":scope > .catalogue-results"));
    linkFilters.current = null;
    currentKey.current = key;
    const previous = saved.get(key);
    saved.delete(key);
    // Suivant puis Précédent peut rouvrir cette fiche sans nouveau clic.
    if (navigationType !== "REPLACE") openedLink.current = previous?.link;
    if (main && previous) {
      // Réduire le menu modifie la largeur disponible sans redimensionner la fenêtre.
      const resized = previous.width !== main.clientWidth;
      const shorter = window.innerHeight < previous.viewportHeight;
      if (!resized) main.style.minHeight = previous.height;
      const link = previous.link;
      if (link && (resized || shorter || link.keyboard)) {
        const card = [...main.querySelectorAll<HTMLAnchorElement>("a[href]")]
          .find((a) => a.getAttribute("href") === link.href);
        // La nouvelle rangée peut attendre sa dernière carte. Montrer les
        // produits déjà lus sans attendre la réponse de la page suivante.
        if (resized && card && !card.getClientRects().length)
          card.closest(".catalogue-grid")?.lastElementChild?.setAttribute("data-reprise", "");
        if (link.keyboard) card?.focus({ preventScroll: true });
        // Après rotation, l'ancienne ordonnée peut désigner une autre rangée.
        // Recentrer la carte après ScrollRestoration, avant le premier affichage.
        if ((resized || shorter) && card) queueMicrotask(() => {
          if (!card.isConnected) return;
          if (!resized) {
            const rect = card.getBoundingClientRect();
            const bottom = main.querySelector(".catalogue-dock")?.getBoundingClientRect().top ?? window.innerHeight;
            if (rect.top + rect.height / 2 < bottom) return;
          }
          card.scrollIntoView({ block: "center", behavior: "instant" });
        });
      }
    }
    return () => {
      const link = openedLink.current;
      if (!main || (!main.style.minHeight && !link)) return;
      saved.set(key, {
        width: main.clientWidth, viewportHeight: window.innerHeight, height: main.style.minHeight, link,
      });
      if (saved.size > 32) saved.delete(saved.keys().next().value!);
    };
  }, [key, navigationType, search, shelf]);

  function cancelDelay() {
    deferredForm.current = null;
    clearTimeout(timer.current);
    timer.current = undefined;
  }

  // Conserver la hauteur jusqu'au rendu final, même si le tarif ou le
  // devis remplace la requête des filtres. Une fiche ou un autre rayon
  // annule en revanche la saisie en attente.
  useClientLayoutEffect(() => {
    if (destination) {
      if (!changingSelection.current) cancelDelay();
      return;
    }
    changingSelection.current = false;
    // Une page de l’ancienne grille a pu agrandir la réserve pendant
    // la recherche. Ne conserver que la hauteur utile à la position lue.
    if (pending.current && navigationType === "REPLACE")
      reserve(page.current?.querySelector<HTMLElement>(":scope > .catalogue-results"));
    pending.current = false;
    if (deferredForm.current) apply(deferredForm.current);
  }, [destination, key, navigationType]);

  function reserve(results?: HTMLElement | null) {
    const main = page.current;
    if (!main) return;
    if (window.scrollY <= 0) {
      main.style.removeProperty("min-height");
      return;
    }
    // Le clavier virtuel peut réduire la fenêtre pendant la recherche.
    let bottom = Math.max(height.current, window.innerHeight);
    // Une grille plus haute que l'écran commence sous la barre fixe et
    // doit défiler dès le premier geste, sans vide après la dernière carte.
    if (results) {
      const top = parseFloat(getComputedStyle(results).top) || 0;
      const padding = parseFloat(getComputedStyle(main).paddingBottom);
      bottom = Math.max(bottom, top + results.getBoundingClientRect().height + padding);
    }
    main.style.minHeight = Math.ceil(bottom - main.getBoundingClientRect().top) + "px";
  }

  useClientLayoutEffect(() => {
    const main = page.current;
    // React peut différer le rendu de la prochaine route. Annuler la
    // recherche dès le clic, avant le démarrage de cette transition.
    const followLink = (event: MouseEvent) => {
      if (event.button || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      const link = event.target instanceof Element && event.target.closest("a[href]");
      if (!link || link.matches('[target="_blank"], [download]')) return;
      cancelDelay();
      // Une saisie peut arriver avant que le routeur publie la nouvelle
      // adresse. Garder les filtres du lien dès le clic, même s’il les efface.
      linkFilters.current = link instanceof HTMLAnchorElement &&
        link.origin === window.location.origin && link.pathname === window.location.pathname
        ? new URLSearchParams(link.search)
        : null;
      openedLink.current = main?.contains(link) && link.matches(".catalogue-card, .catalogue-item .brand-link, .project-list a")
        ? { href: link.getAttribute("href")!, keyboard: event.detail === 0 }
        : undefined;
    };
    let width = window.innerWidth;
    height.current = window.innerHeight;
    function resize() {
      if (width !== window.innerWidth) {
        width = window.innerWidth;
        height.current = window.innerHeight;
        main?.style.removeProperty("min-height");
      } else {
        height.current = Math.max(height.current, window.innerHeight);
        if (main?.style.minHeight) reserve();
      }
    }
    let previousY = window.scrollY;
    function scroll() {
      const up = previousY - window.scrollY;
      previousY = window.scrollY;
      // Suivre la position pendant la requête, puis libérer la réserve
      // en haut de page. Le défilement seul ne doit pas créer de hauteur.
      if (pending.current || (window.scrollY <= 0 && main?.style.minHeight)) return reserve();
      if (up <= 0 || !main?.style.minHeight) return;

      // Une liste courte peut rester collée pendant toute la remontée.
      // Mesurer sa place sans ancrage et retirer seulement le vide qui
      // la précède, en conservant la distance du premier geste.
      const list = main.querySelector<HTMLElement>(
        ":scope > :is(.catalogue-results, .empty-state, .list-card)",
      );
      if (!list) return;
      const rect = list.getBoundingClientRect();
      const top = parseFloat(getComputedStyle(list).top);
      if (Math.round(rect.top) !== Math.round(top)) return;
      // Sur les listes plus grandes que l’écran, une partie du geste a
      // déjà déplacé les cartes avant que la première rangée ne se fixe.
      const bottom = main.getBoundingClientRect().bottom - parseFloat(getComputedStyle(main).paddingBottom);
      const frozen = Math.min(up, bottom - rect.bottom);
      if (frozen <= 0) return;
      const inlineTop = list.style.top;
      list.style.top = "auto";
      const gap = rect.top - list.getBoundingClientRect().top;
      list.style.top = inlineTop;
      if (gap <= 0) return;
      window.scrollTo({ top: window.scrollY - gap - frozen, behavior: "instant" });
      previousY = window.scrollY;
      reserve();
    }
    document.addEventListener("click", followLink, true);
    window.addEventListener("resize", resize);
    window.addEventListener("scroll", scroll, { passive: true });
    return () => {
      changingSelection.current = false;
      pending.current = false;
      cancelDelay();
      document.removeEventListener("click", followLink, true);
      window.removeEventListener("resize", resize);
      window.removeEventListener("scroll", scroll);
    };
  }, [shelf]);

  // Lorsque la grille est retenue par le bas de la page, agrandir la
  // réserve avant de peindre les nouvelles rangées pour garder la carte lue.
  const anchor = useRef<{ list: HTMLElement; top: number }>();
  function beforeAppend() {
    const main = page.current;
    if (!main?.style.minHeight) return;
    const list = main.querySelector<HTMLElement>(":scope > .catalogue-results");
    if (list) anchor.current = { list, top: list.getBoundingClientRect().top };
  }
  useClientLayoutEffect(() => {
    const main = page.current;
    const previous = anchor.current;
    anchor.current = undefined;
    if (!previous?.list.isConnected || !main?.style.minHeight) return;
    const rect = previous.list.getBoundingClientRect();
    if (rect.top >= previous.top) return;
    const padding = parseFloat(getComputedStyle(main).paddingBottom);
    main.style.minHeight = Math.ceil(previous.top - main.getBoundingClientRect().top + rect.height + padding) + "px";
  });

  function apply(form: HTMLFormElement | null, delay = 0) {
    cancelDelay();
    linkFilters.current = null;
    // Attendre le tarif ou le devis, puis lire la saisie la plus récente.
    if (changingSelection.current) {
      deferredForm.current = form;
      return;
    }
    timer.current = setTimeout(() => {
      timer.current = undefined;
      if (!form?.isConnected) return;
      reserve();
      pending.current = true;
      void submit(form, { replace: true, preventScrollReset: true });
    }, delay);
  }

  // Retenir le choix dès le clic. Une saisie peut arriver avant que
  // useNavigation ne signale le changement de devis ou de tarif.
  function beginSelection() {
    changingSelection.current = true;
    if (timer.current === undefined && !pending.current && !deferredForm.current) return false;
    cancelDelay();
    pending.current = true;
    reserve();
    return true;
  }
  return { page, apply, beforeAppend, beginSelection, linkFilters };
}
