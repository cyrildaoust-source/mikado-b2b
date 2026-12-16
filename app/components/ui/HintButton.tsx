import { Slot } from "radix-ui";
import {
  forwardRef,
  useEffect,
  useId,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type ReactElement,
} from "react";
import { createPortal } from "react-dom";
import { Button } from "./button";

/** Une commande reste en place pendant le survol et l'appui long, même
 * quand le menu n'a pas encore été chargé. */
export function Hint({
  hint,
  children,
}: {
  hint: string;
  children: ReactElement;
}) {
  const id = useId();
  const [anchor, setAnchor] = useState<DOMRect>();
  const timer = useRef<ReturnType<typeof setTimeout>>();

  const hide = () => {
    clearTimeout(timer.current);
    setAnchor(undefined);
  };

  const showLater = (el: HTMLElement) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(
      () => setAnchor(el.getBoundingClientRect()),
      400,
    );
  };

  useEffect(() => {
    if (!anchor) return;

    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") hide();
    };

    window.addEventListener("keydown", escape);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("resize", hide);

    return () => {
      window.removeEventListener("keydown", escape);
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("resize", hide);
    };
  }, [anchor]);
  useEffect(() => () => clearTimeout(timer.current), []);

  return (
    <>
      <Slot.Root
        aria-describedby={anchor ? id : undefined}
        onPointerEnter={(e) => {
          if (e.pointerType !== "touch") showLater(e.currentTarget);
        }}
        onPointerLeave={hide}
        onPointerDownCapture={(e) => {
          hide();

          if (e.pointerType === "touch") showLater(e.currentTarget);
        }}
        onPointerUp={hide}
        onPointerCancel={hide}
        onFocus={(e) => {
          if (e.currentTarget.matches(":focus-visible"))
            setAnchor(e.currentTarget.getBoundingClientRect());
        }}
        onBlur={hide}
      >
        {children}
      </Slot.Root>
      {anchor &&
        createPortal(
          <span
            id={id}
            role="tooltip"
            className="pointer-events-none fixed z-(--z-calque) w-fit max-w-[calc(100vw-var(--espace-16))] rounded-md bg-foreground px-3 py-1.5 text-xs text-background"
            ref={(el) => {
              if (!el) return;

              const x = anchor.left + (anchor.width - el.offsetWidth) / 2;
              const y = anchor.top - el.offsetHeight - 6;

              el.style.left = `${Math.max(8, Math.min(x, innerWidth - el.offsetWidth - 8))}px`;
              el.style.top = `${y < 8 ? anchor.bottom + 6 : y}px`;
            }}
          >
            {hint}
          </span>,
          document.body,
        )}
    </>
  );
}

export const TooltipButton = forwardRef<
  HTMLButtonElement,
  ComponentPropsWithoutRef<typeof Button> & { hint: string }
>(function TooltipButton({ hint, ...props }, ref) {
  return (
    <Hint hint={hint}>
      <Button
        ref={ref}
        type="button"
        variant="ghost"
        size="icon"
        aria-label={hint}
        {...props}
      />
    </Hint>
  );
});
