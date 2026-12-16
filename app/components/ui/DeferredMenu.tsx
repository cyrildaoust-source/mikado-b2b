import { Slot } from "radix-ui";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type ComponentType,
  type PointerEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { useT } from "../../i18n/react";

export { TooltipButton } from "./HintButton";

const load = () => import("./dropdown-menu");
let ready: Menu | undefined;

// Un import raté reste en erreur dans le cache du navigateur. Hors ligne,
// garder le menu déjà en mémoire ou offrir le repli sans lancer la requête.
function prepare() {
  if (ready) return Promise.resolve(ready);

  if (!navigator.onLine) return Promise.reject();

  return load().then((parts) => (ready = parts));
}

type Menu = Awaited<ReturnType<typeof load>>;

const Parts = createContext<{
  menu: Menu;
  keyboard: React.MutableRefObject<boolean>;
} | null>(null);

function part<P extends object>(select: (menu: Menu) => ComponentType<P>) {
  return function MenuPart(props: P) {
    const Component = select(useContext(Parts)!.menu);

    return <Component {...props} />;
  };
}

export const DropdownMenuGroup = part((m) => m.DropdownMenuGroup);
export const DropdownMenuItem = part((m) => m.DropdownMenuItem);
export const DropdownMenuLabel = part((m) => m.DropdownMenuLabel);
export const DropdownMenuRadioGroup = part((m) => m.DropdownMenuRadioGroup);
export const DropdownMenuRadioItem = part((m) => m.DropdownMenuRadioItem);
export const DropdownMenuCheckboxItem = part((m) => m.DropdownMenuCheckboxItem);
export const DropdownMenuSeparator = part((m) => m.DropdownMenuSeparator);

export function DropdownMenuContent(
  props: ComponentProps<Menu["DropdownMenuContent"]>,
) {
  const { menu, keyboard } = useContext(Parts)!;

  return (
    <menu.DropdownMenuContent
      {...props}
      onFocus={(event) => {
        // Au premier appui Radix n'était pas monté pour voir la touche.
        // Reproduire sa sélection du premier choix disponible, une seule fois.
        props.onFocus?.(event);

        if (!keyboard.current || event.defaultPrevented) return;
        keyboard.current = false;

        if (event.target !== event.currentTarget) return;

        const choices = event.currentTarget.querySelectorAll<HTMLElement>(
          '[role^="menuitem"]:not([data-disabled])',
        );

        for (const choice of choices) {
          if (!choice.getClientRects().length) continue;
          choice.focus({ preventScroll: true });
          break;
        }
      }}
    />
  );
}

/** Le bouton reste le même pendant le survol, la prise de focus et le chargement.
 * Au doigt, attendre le clic : le premier contact peut amorcer un pincement. */
export function DeferredMenu({
  trigger,
  children,
  modal,
  disabled,
  busy,
  open: controlled,
  onOpenChange,
  offline,
  onErrorChange,
}: {
  trigger: ReactElement;
  children: ReactNode;
  modal?: boolean;
  disabled?: boolean;
  busy?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  offline?: (close: () => void) => ReactNode;
  onErrorChange?: (failed: boolean) => void;
}) {
  const { t } = useT();
  const [menu, setMenu] = useState<Menu | null>(null);
  const [requested, request] = useState(false);
  const [failed, setFailed] = useState(false);
  const [localOpen, setLocalOpen] = useState(false);
  const open = controlled ?? localOpen;

  const setOpen = useCallback(
    (next: boolean) => {
      if (controlled === undefined) setLocalOpen(next);
      onOpenChange?.(next);
    },
    [controlled, onOpenChange],
  );

  const touch = useRef(false);
  const keyboard = useRef(false);

  useEffect(() => {
    if (!requested) return;

    if (disabled) {
      request(false);

      return;
    }

    let active = true;
    const cancel = () => request(false);

    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") e.preventDefault();

      if (e.key === "Escape" || e.key === "Tab") cancel();
    };

    document.addEventListener("pointerdown", cancel, true);
    document.addEventListener("keydown", key, true);
    prepare().then(
      (parts) => {
        if (!active) return;
        request(false);
        setMenu(parts);
        setOpen(true);
      },
      () => {
        if (!active) return;
        request(false);

        if (onErrorChange) onErrorChange(true);
        else setFailed(true);
      },
    );

    return () => {
      active = false;
      document.removeEventListener("pointerdown", cancel, true);
      document.removeEventListener("keydown", key, true);
    };
  }, [requested, disabled, setOpen, onErrorChange]);

  useEffect(() => {
    if (!failed || offline) return;
    const timer = setTimeout(() => setFailed(false), 6000);

    return () => clearTimeout(timer);
  }, [failed, offline]);

  const capture = (e: PointerEvent) => {
    touch.current = e.pointerType === "touch";

    // WebKit supprime le clic si l'appui initial est annulé.
    if (touch.current) e.stopPropagation();
  };

  if (menu) {
    return (
      <Parts.Provider value={{ menu, keyboard }}>
        <menu.DropdownMenu modal={modal} open={open} onOpenChange={setOpen}>
          <menu.DropdownMenuTrigger
            asChild
            disabled={disabled}
            aria-busy={busy || undefined}
            onPointerDownCapture={capture}
            onClick={(event) => {
              if (touch.current || !event.detail) setOpen(!open);
            }}
          >
            {trigger}
          </menu.DropdownMenuTrigger>
          {children}
        </menu.DropdownMenu>
      </Parts.Provider>
    );
  }

  const warm = () => {
    if (!disabled) void prepare().catch(() => {});
  };

  const show = (byKey: boolean) => {
    if (disabled) return;
    keyboard.current = byKey;

    if (onErrorChange) onErrorChange(false);
    else setFailed(false);

    if (ready) {
      setMenu(ready);
      setOpen(true);
    } else {
      request(true);
    }
  };

  return (
    <>
      <Slot.Root
        data-slot="dropdown-menu-trigger"
        data-state="closed"
        data-disabled={disabled ? "" : undefined}
        className={requested ? "cursor-progress opacity-60" : undefined}
        aria-haspopup="menu"
        aria-expanded={failed && !!offline}
        aria-busy={requested || busy || undefined}
        onFocus={warm}
        onPointerEnter={warm}
        onPointerDownCapture={capture}
        onPointerDown={(e) => {
          if (disabled || e.button !== 0 || e.ctrlKey) return;
          e.preventDefault();
          show(false);
        }}
        onClick={(e) => {
          if (touch.current || !e.detail) show(false);
        }}
        onKeyDown={(e) => {
          if (!["Enter", " ", "ArrowDown"].includes(e.key)) return;
          e.preventDefault();
          show(true);
        }}
      >
        {trigger}
      </Slot.Root>
      {requested && (
        <span className="sr-only" role="status">
          {t("Chargement…")}
        </span>
      )}
      {failed &&
        (offline
          ? offline(() => setFailed(false))
          : createPortal(
              <span
                role="alert"
                className="fixed inset-x-4 bottom-4 z-(--z-calque) mx-auto w-fit rounded-md bg-foreground px-3 py-2 text-sm text-background"
              >
                {t(
                  "Connexion interrompue. Vérifiez votre réseau, puis réessayez.",
                )}
              </span>,
              document.body,
            ))}
    </>
  );
}
