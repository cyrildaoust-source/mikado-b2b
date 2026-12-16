import { ChevronDown } from "lucide-react";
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
  // Au chargement comme après ouverture, conserver le fond de la barre du catalogue.
  const button = (
    <Button
      data-slot="button"
      type="button"
      variant="ghost"
      disabled={disabled}
      className="justify-between gap-1.5 whitespace-nowrap shadow-none"
      title={title}
    >
      <small>{label}</small>
      <strong title={current} data-coupe-admise="barre du catalogue">{current ?? placeholder}</strong>
      <ChevronDown className="size-4 shrink-0" aria-hidden="true" />
    </Button>
  );

  // Au doigt, le premier appui hors du menu le ferme sans activer le lien derrière.
  const touch = typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;
  return (
    <DeferredMenu trigger={button} modal={touch} disabled={disabled} onErrorChange={setError}>
      <DockOptions {...options} />
    </DeferredMenu>
  );
}
