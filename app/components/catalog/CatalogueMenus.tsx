import { useEffect, useState, type ComponentPropsWithoutRef } from "react";
import { useLocation } from "react-router";
import { ChevronDown } from "lucide-react";
import { Button } from "../ui/button";
import { PriceViewButton, PriceViewContainer, usePriceChoices } from "./PriceViewButton";
import type { Options } from "./CatalogueOptions";

const load = () => import("./CatalogueOptions");
const prepare = () => void load().catch(() => undefined);

// Le serveur affiche les boutons complets. Un survol ou le focus prépare
// les listes sans déplacer le focus. Seule une ouverture active le menu.
function useCatalogueMenu(setError: (failed: boolean) => void) {
  const [menus, setMenus] = useState<Awaited<ReturnType<typeof load>>>();
  const [waiting, setWaiting] = useState<HTMLButtonElement | null>(null);
  const { key } = useLocation();

  useEffect(() => setWaiting(null), [key]);
  useEffect(() => {
    if (!waiting) return;

    setError(false);
    const controller = new AbortController();
    const { signal } = controller;

    const cancel = () => {
      controller.abort();
      setWaiting(null);
    };

    // Sur écran tactile, un appui sur une autre commande peut laisser
    // le focus intact. Dans ce cas, le premier menu ne doit plus s’ouvrir.
    const outside = (event: Event) => {
      if (!event.composedPath().includes(waiting)) cancel();
    };

    document.addEventListener("pointerdown", outside, { capture: true, signal });
    document.addEventListener("click", outside, { capture: true, signal });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") cancel();
    }, { capture: true, signal });

    void load().then(
      (module) => {
        if (signal.aborted) return;

        if (waiting.isConnected && !waiting.disabled) setMenus(module);
        cancel();
      },
      () => {
        if (signal.aborted) return;

        cancel();
        setError(true);
      },
    );

    return () => controller.abort();
  }, [waiting, setError]);

  const trigger: ComponentPropsWithoutRef<typeof Button> | undefined = menus ? undefined : {
    "aria-haspopup": "menu",
    "aria-expanded": false,
    "aria-busy": waiting ? true : undefined,
    onFocus: prepare,
    onPointerEnter: prepare,
    onBlur: () => setWaiting(null),
    onClick: (event) => setWaiting(waiting ? null : event.currentTarget),
    onKeyDown: (event) => {
      if (event.key !== "ArrowDown") return;

      event.preventDefault();
      setWaiting(event.currentTarget);
    },
  };

  return { menus, trigger };
}

export function CataloguePriceMenu({ returnTo, setError }: {
  returnTo: () => string;
  setError: (failed: boolean) => void;
}) {
  const { menus, trigger } = useCatalogueMenu(setError);
  const prices = usePriceChoices();

  if (!prices) return null;

  if (menus) return <menus.PriceViewMenu defaultOpen returnTo={returnTo} />;

  return (
    <PriceViewContainer>
      <PriceViewButton prices={prices} {...trigger} />
    </PriceViewContainer>
  );
}

export function DockMenu({ label, current, placeholder, title, disabled, setError, ...options }: Options & {
  setError: (failed: boolean) => void;
  label: string;
  current?: string;
  placeholder?: string;
  title: string;
  disabled?: boolean;
}) {
  const { menus, trigger } = useCatalogueMenu(setError);

  const button = (
    <Button
      type="button"
      variant="ghost"
      disabled={disabled}
      className="justify-between gap-1.5 whitespace-nowrap shadow-none"
      title={title}
      {...trigger}
    >
      <small>{label}</small>
      <strong title={current} data-coupe-admise="barre du catalogue">{current ?? placeholder}</strong>
      <ChevronDown className="size-4 shrink-0" aria-hidden="true" />
    </Button>
  );

  return menus ? <menus.DockOptions button={button} {...options} /> : button;
}
