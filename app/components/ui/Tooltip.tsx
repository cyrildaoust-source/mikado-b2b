/**
 * Tooltip (Radix), sources façon shadcn/ui, classes `ui-*`.
 * Raccourci : `<Tip label="Rechercher" keys="⌘K"><button…/></Tip>`.
 * TooltipProvider est monté une fois dans app/routes/app.tsx.
 */
import * as React from "react";
import * as TooltipPrimitive from "@radix-ui/react-tooltip";

const cx = (...c: (string | false | null | undefined)[]) =>
  c.filter(Boolean).join(" ");

export const TooltipProvider = TooltipPrimitive.Provider;
export const Tooltip = TooltipPrimitive.Root;
export const TooltipTrigger = TooltipPrimitive.Trigger;

export const TooltipContent = React.forwardRef<
  React.ElementRef<typeof TooltipPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof TooltipPrimitive.Content>
>(({ className, sideOffset = 4, ...props }, ref) => (
  <TooltipPrimitive.Portal>
    <TooltipPrimitive.Content
      ref={ref}
      sideOffset={sideOffset}
      className={cx("ui-tooltip", className)}
      {...props}
    />
  </TooltipPrimitive.Portal>
));
TooltipContent.displayName = "TooltipContent";

/** Bulle sur un élément unique (bouton, lien), avec un raccourci facultatif. */
export function Tip({
  label,
  keys,
  side,
  children,
}: {
  label: React.ReactNode;
  keys?: string;
  side?: "top" | "right" | "bottom" | "left";
  children: React.ReactElement;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side={side}>
        {label}
        {keys && <kbd className="ui-kbd">{keys}</kbd>}
      </TooltipContent>
    </Tooltip>
  );
}
