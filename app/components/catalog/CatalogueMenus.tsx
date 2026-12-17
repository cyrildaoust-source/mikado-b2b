import { ChevronDown } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { stickyBarBottom } from "../../lib/barre";
import { PriceViewMenu } from "../PriceViewMenu";
import { Button } from "../ui/button";
import { DeferredMenu } from "../ui/DeferredMenu";
import { DockOptions, type Options } from "./CatalogueOptions";

export function CataloguePriceMenu(props: {
  returnTo: () => string;
  setError: (failed: boolean) => void;
}) {
  return <PriceViewMenu catalogue={props} />;
}

export function DockMenu({ label, current, placeholder, title, disabled, setError, ...options }: Options & {
  setError: (failed: boolean) => void;
  label: string;
  current?: string;
  placeholder?: string;
  title: string;
  disabled?: boolean;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  // Au chargement comme après ouverture, conserver le fond de la barre du catalogue.
  const button = options.kind === "sort" ? (
    <Button type="button" variant="secondary" className="sort-field" aria-label={[label, current].join(" · ")}>
      <span>{current}</span>
      <ChevronDown className="size-4 shrink-0" aria-hidden="true" />
    </Button>
  ) : (
    <Button
      ref={trigger}
      data-slot="button"
      type="button"
      variant="ghost"
      disabled={disabled}
      className="justify-between gap-1.5 whitespace-nowrap shadow-none pointer-coarse:min-h-touch"
      title={title}
    >
      <small>{label}</small>
      <strong title={current} data-coupe-admise="barre du catalogue">{current ?? placeholder}</strong>
      <ChevronDown className="size-4 shrink-0" aria-hidden="true" />
    </Button>
  );

  // Au doigt, le premier appui hors du menu le ferme sans activer le lien derrière.
  const touch = typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;
  const [open, setOpen] = useState(false);
  const [barBottom, setBarBottom] = useState(0);
  const toggle = useCallback((next: boolean) => {
    if (next) setBarBottom(stickyBarBottom());
    setOpen(next);
  }, []);
  useEffect(() => {
    if (!touch || !open) return;
    // Le menu est rendu dans un portail. Le reste de la page, masqué aux
    // lecteurs d’écran par Radix, doit aussi quitter le parcours au clavier.
    const page = document.querySelector<HTMLElement>(".pro-app");
    if (!page || page.inert) return;
    page.inert = true;
    return () => { page.inert = false; };
  }, [open, touch]);
  return (
    <DeferredMenu trigger={button} modal={touch} open={open} onOpenChange={toggle} disabled={disabled} onErrorChange={setError}>
      <DockOptions {...options} barBottom={barBottom} trigger={trigger} />
    </DeferredMenu>
  );
}
