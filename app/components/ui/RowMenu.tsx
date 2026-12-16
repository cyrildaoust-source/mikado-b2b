import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, Ellipsis } from "lucide-react";
import { stickyBarBottom } from "../../lib/barre";
import { Button } from "./button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "./dropdown-menu";
import { TooltipButton } from "./tooltip";

export function RowMenu({
  label,
  hint,
  children,
  className = "",
  summary,
  busy,
  disabled,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
  className?: string;
  summary?: ReactNode;
  busy?: boolean;
  disabled?: boolean;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [list, setList] = useState<HTMLDivElement | null>(null);
  const [top, setTop] = useState<number | null>(null);
  useEffect(() => {
    const button = trigger.current;
    if (top === null || !list || !button?.closest(".pro-app")) return;
    const visible = new Set<Element>();
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) visible.add(entry.target);
        else visible.delete(entry.target);
      }
      if (visible.size) return;
      if (list.contains(document.activeElement)) button.focus({ preventScroll: true });
      setTop(null);
    }, { rootMargin: `-${top}px 0px 0px` });
    observer.observe(button);
    observer.observe(list);
    return () => observer.disconnect();
  }, [list, top]);

  return (
    <span className={`row-menu ${className}`.trim()}>
      <DropdownMenu
        modal={false}
        open={top !== null && !disabled}
        onOpenChange={(open) => setTop(open ? stickyBarBottom() : null)}
      >
        <DropdownMenuTrigger asChild disabled={disabled}>
          {summary ? (
            <Button ref={trigger} type="button" variant="ghost" className="shadow-none" aria-label={label} aria-busy={busy || undefined}>
              {summary}
              {typeof summary === "string" && <ChevronDown aria-hidden="true" />}
            </Button>
          ) : (
            <TooltipButton ref={trigger} hint={hint ?? label} aria-label={label} aria-busy={busy || undefined} className="shadow-none">
              <Ellipsis aria-hidden="true" />
            </TooltipButton>
          )}
        </DropdownMenuTrigger>
        {!disabled && (
          <DropdownMenuContent asChild align="end" collisionPadding={{ top: (top ?? 0) + 8, right: 8, bottom: 8, left: 8 }}>
            <div ref={setList}>{children}</div>
          </DropdownMenuContent>
        )}
      </DropdownMenu>
    </span>
  );
}
