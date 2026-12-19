import { useEffect, useRef, type DragEvent as ReactDragEvent } from "react";
import { jeton } from "../../design/jetons";

// L’image native peut être réduite et atténuée par le système. Seul le visuel
// suit le pointeur ici. Le navigateur garde la gestion du dépôt et de l’annulation.
export function useDragPreview() {
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);

  return (event: ReactDragEvent, source: Element, title: string) => {
    const app = source.closest(".pro-app[data-espace-pro]");
    if (!app) return;
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    const { signal } = controller;
    const preview = document.createElement("div");
    preview.className = "drag-preview";
    preview.inert = true;
    preview.setAttribute("aria-hidden", "true");

    // Reprendre uniquement le visuel de la fiche, sans champs, menus ni identifiants.
    const row = source.querySelector(".drag-row") ?? source;
    const image = row.querySelector(".product-thumb, .manual-icon, .product-placeholder, .catalogue-photo img");
    if (image) preview.append(image.cloneNode(true));
    const text = document.createElement("span");
    const name = document.createElement("strong");
    name.textContent = title;
    text.append(name);
    const reference = row.querySelector("[data-reference]")?.textContent;
    if (reference) {
      const caption = document.createElement("small");
      caption.textContent = reference;
      text.append(caption);
    }
    preview.append(text);
    const count = source.querySelectorAll(".drag-row").length;
    if (count > 1) {
      const more = document.createElement("b");
      more.textContent = `+${count - 1}`;
      preview.append(more);
    }

    const blank = document.createElement("canvas");
    blank.width = blank.height = 1;
    preview.append(blank);
    app.append(preview);
    event.dataTransfer.setDragImage(blank, 0, 0);

    const gap = parseFloat(jeton("--espace-14"));
    const margin = parseFloat(jeton("--espace-20"));
    const move = ({ clientX, clientY }: MouseEvent | ReactDragEvent) => {
      // Une gouttière de défilement réservée peut réduire la surface peinte
      // sans changer clientWidth. Garder le cadre entier dans l’application.
      const edge = Math.min(document.documentElement.clientWidth, app.getBoundingClientRect().right);
      const right = Math.floor(edge - preview.offsetWidth - margin);
      const bottom = document.documentElement.clientHeight - preview.offsetHeight - margin;
      const x = Math.max(gap, Math.min(clientX + gap, right));
      const y = clientY + gap <= bottom ? clientY + gap : Math.max(gap, clientY - preview.offsetHeight - gap);
      preview.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
      preview.style.visibility = "visible";
    };
    move(event);
    const stop = () => controller.abort();
    signal.addEventListener("abort", () => preview.remove(), { once: true });
    // Les cibles du devis arrêtent la propagation. Écouter avant elles, sans
    // modifier dropEffect ni permettre de nouveaux dépôts.
    const capture = { signal, capture: true };
    document.addEventListener("dragenter", move, capture);
    document.addEventListener("dragover", move, capture);
    document.addEventListener("dragleave", (e) => {
      if (!e.relatedTarget) preview.style.visibility = "hidden";
    }, capture);
    document.addEventListener("dragend", stop, capture);
    document.addEventListener("drop", stop, capture);
    window.addEventListener("blur", stop, { signal });
    window.addEventListener("pagehide", stop, { signal });
  };
}
