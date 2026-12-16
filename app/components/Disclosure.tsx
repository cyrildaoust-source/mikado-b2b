import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./ui/collapsible";

export function Disclosure({
  title,
  id,
  tabIndex,
  aside,
  defaultOpen,
  onOpenChange,
  keepMounted,
  className = "",
  children,
}: {
  title: ReactNode;
  id?: string;
  tabIndex?: number;
  aside?: ReactNode;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  keepMounted?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Collapsible id={id} tabIndex={tabIndex} defaultOpen={defaultOpen} onOpenChange={onOpenChange} className={`disclosure ${className}`.trim()}>
      <CollapsibleTrigger className="group/disclosure">
        <ChevronRight className="size-3.5 shrink-0 transition-transform group-data-[state=open]/disclosure:rotate-90" aria-hidden="true" />
        <span>{title}</span>
        {aside != null && aside !== "" && <small className="disclosure-aside">{aside}</small>}
      </CollapsibleTrigger>
      <CollapsibleContent
        forceMount={keepMounted || undefined}
        className={keepMounted ? "data-[state=closed]:hidden" : undefined}
      >
        {children}
      </CollapsibleContent>
    </Collapsible>
  );
}
