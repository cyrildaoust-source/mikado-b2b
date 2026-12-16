import { useEffect, useRef, useState } from "react";
import { PriceViewButton, PriceViewContainer, usePriceChoices } from "./catalog/PriceViewButton";
import {
  DeferredMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "./ui/DeferredMenu";
import { useLocation, useSubmit } from "react-router";
import { useT } from "../i18n/react";
import { stickyBarBottom } from "../lib/barre";

export function PriceViewMenu({
  className = "",
  inQuote = false,
  catalogue,
}: {
  className?: string;
  /** Catalogue du devis : les lignes restent en prix public HTVA (constat 17). */
  inQuote?: boolean;
  catalogue?: {
    returnTo: () => string;
    setError: (failed: boolean) => void;
  };
}) {
  const { t } = useT();
  const prices = usePriceChoices();
  const { pathname, search, key } = useLocation();
  const submit = useSubmit();
  const menu = useRef<HTMLButtonElement>(null);
  const [panel, setPanel] = useState<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const previous = useRef(key);
  useEffect(() => {
    if (previous.current !== key) setOpen(false);
    previous.current = key;
  }, [key]);
  useEffect(() => {
    const trigger = menu.current;
    if (!open || !trigger || !panel) return;
    const visible = new Set<Element>();
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) visible.add(entry.target);
        else visible.delete(entry.target);
      }
      if (!visible.size) setOpen(false);
    }, { rootMargin: `-${stickyBarBottom()}px 0px 0px` });
    observer.observe(trigger);
    observer.observe(panel);
    const page = trigger.closest("main");
    // Seules les commandes sous la liste perdent leur cible tactile.
    const controls = page?.querySelectorAll<HTMLElement>(
      ".catalogue-shelves > :not([inert]), .catalogue-filters > :not([inert]), .product-values > :not([inert])",
    ) ?? [];
    const cover = () => {
      const box = panel.getBoundingClientRect();
      for (const control of controls) {
        const target = control.querySelector(':scope > [role="checkbox"]') ?? control;
        const rect = target.getBoundingClientRect();
        // Une bande de 24 px suffit pour atteindre une cible (WCAG 2.5.8).
        const visible = Math.max(box.left - rect.left, rect.right - box.right,
          box.top - rect.top, rect.bottom - box.bottom);
        control.inert = visible < 24 && rect.left < box.right && rect.right > box.left &&
          rect.top < box.bottom && rect.bottom > box.top;
      }
    };
    const frame = requestAnimationFrame(cover);
    window.addEventListener("resize", cover);
    window.addEventListener("scroll", cover, true);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", cover);
      window.removeEventListener("scroll", cover, true);
      controls.forEach((element) => { element.inert = false; });
    };
  }, [open, panel]);
  if (!prices) return null;
  const { current, choices } = prices;
  return (
    <PriceViewContainer
      className={className}
      note={inQuote && (
        <small className="price-view-note" aria-hidden={current === "htva"}>{t("Le devis reste en prix public HTVA.")}</small>
      )}
    >
      <DeferredMenu
        modal={false}
        open={open}
        onOpenChange={setOpen}
        onErrorChange={catalogue?.setError}
        trigger={
          <PriceViewButton
            ref={menu}
            prices={prices}
            data-slot={catalogue ? "button" : "dropdown-menu-trigger"}
          />
        }
      >
        <DropdownMenuContent
          align="end"
          asChild
          onCloseAutoFocus={(event) => {
            const button = menu.current;
            if (!button || document.activeElement?.closest('[role="dialog"], [role="alertdialog"], dialog[open]')) {
              event.preventDefault();
              return;
            }
            // La fermeture peut finir après un défilement ou la réponse du serveur.
            // Le retour du focus ne doit pas ramener le catalogue en haut.
            const box = button.getBoundingClientRect();
            if (box.bottom <= stickyBarBottom() || box.top >= window.innerHeight) {
              event.preventDefault();
              if (document.activeElement === document.body) button.focus({ preventScroll: true });
            }
          }}
        >
          <div ref={setPanel}>
            <DropdownMenuRadioGroup
              value={current}
              onValueChange={(view) =>
                submit(
                  { view, next: catalogue?.returnTo() ?? pathname + search },
                  { method: "post", action: "/app/prix-pro", replace: true, preventScrollReset: true },
                )
              }
            >
              {choices.map((choice) => (
                <DropdownMenuRadioItem key={choice.value} value={choice.value}>
                  <span className="grid">
                    {choice.label}
                    <small className="text-muted-foreground">{choice.hint}</small>
                  </span>
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </div>
        </DropdownMenuContent>
      </DeferredMenu>
    </PriceViewContainer>
  );
}
